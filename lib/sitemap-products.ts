import 'server-only'
import { pool } from '@/lib/db'
import { CATALOG_RESET_AT, UPLOADED_ONLY_CATALOG } from '@/lib/catalog-reset-policy'
import { getBrandProductUrl } from '@/lib/brand-catalog'
import { PUBLIC_SITE_URL } from '@/lib/indexing-policy'

interface SitemapProductRow {
  slug: string
  updated_at: Date
  override_updated_at: Date | null
  total_count: string | number
}

export interface ProductSitemapEntry {
  url: string
  lastModified?: string
}

export const PRODUCT_SITEMAP_PAGE_SIZE = 10_000
export const MAX_PRODUCT_SITEMAP_PAGES = 50_000

/** Read publication and hide state in one snapshot, without mutable catalog overlays.
 * A failed query must propagate so a database outage cannot publish an empty sitemap.
 */
export async function listProductSitemapEntries(brand: string, page = 1): Promise<{ entries: ProductSitemapEntry[]; total: number }> {
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PRODUCT_SITEMAP_PAGES) throw new Error('Invalid sitemap page.')
  const { rows } = await pool.query<SitemapProductRow>(
    `SELECT m.slug,m.updated_at,o.updated_at AS override_updated_at,COUNT(*) OVER() AS total_count
     FROM manual_products m LEFT JOIN product_overrides o ON o.brand=m.brand AND o.slug=m.slug
     WHERE m.brand=$1 AND NOT COALESCE(o.hidden,false)
       AND (m.publication_state='published' OR (
         COALESCE(m.publication_state,'legacy')<>'unpublished'
         AND (NOT $2::boolean OR (m.source='upload' AND m.updated_at>$3::timestamptz))
       ))
     ORDER BY m.slug LIMIT $4 OFFSET $5`,
    [brand, UPLOADED_ONLY_CATALOG, CATALOG_RESET_AT, PRODUCT_SITEMAP_PAGE_SIZE, (page - 1) * PRODUCT_SITEMAP_PAGE_SIZE],
  )
  const total = Number(rows[0]?.total_count ?? 0)
  if (!Number.isSafeInteger(total) || total < 0 || total > PRODUCT_SITEMAP_PAGE_SIZE * MAX_PRODUCT_SITEMAP_PAGES) throw new Error('Invalid sitemap size.')
  const entries = rows.map(row => {
    const lastModified = new Date(Math.max(row.updated_at.getTime(), row.override_updated_at?.getTime() ?? 0)).toISOString()
    const url = `${PUBLIC_SITE_URL}${getBrandProductUrl(brand, { canonicalSlug: encodeURIComponent(row.slug) })}`
    if (url.length >= 2048) throw new Error('A published product URL exceeds the sitemap limit.')
    return { url, lastModified }
  })
  return { entries, total }
}
