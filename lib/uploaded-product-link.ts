import 'server-only'
import { pool } from '@/lib/db'
import { isValidBrand } from '@/lib/brand-catalog'
import { CATALOG_RESET_AT, UPLOADED_ONLY_CATALOG, isStorefrontProduct } from '@/lib/catalog-reset-policy'

export async function resolveUploadedProductLink(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{1,500}$/i.test(slug)) return null
  const { rows } = await pool.query(`SELECT m.brand, m.slug, m.source, m.updated_at, to_jsonb(m)->>'publication_state' AS publication_state
    FROM manual_products m
    LEFT JOIN product_overrides o ON o.brand = m.brand AND o.slug = m.slug
    WHERE m.slug = $1 AND COALESCE(o.hidden, false) = false
      AND COALESCE(to_jsonb(m)->>'publication_state','legacy') <> 'unpublished'
      AND (COALESCE(to_jsonb(m)->>'publication_state','legacy') = 'published' OR $3 = false OR (m.source = 'upload' AND m.updated_at > $2::timestamptz))
    LIMIT 2`, [slug, CATALOG_RESET_AT, UPLOADED_ONLY_CATALOG])
  const matches = rows.filter(row => isValidBrand(row.brand) && isStorefrontProduct({ source: row.source, updatedAt: new Date(row.updated_at).toISOString(), publicationState: row.publication_state || 'legacy' }))
  if (matches.length !== 1) return null
  return `/brands/${matches[0].brand}/${matches[0].slug}`
}
