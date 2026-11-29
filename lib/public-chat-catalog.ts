import 'server-only'
import { pool } from '@/lib/db'
import { BRAND_DIRECTORY, getBrandLabel, getBrandProductUrl } from '@/lib/brand-catalog'
import { resolveMake } from '@/lib/ai-catalog'
import { CATALOG_RESET_AT, UPLOADED_ONLY_CATALOG } from '@/lib/catalog-reset-policy'
import { SHIPPING, USED_WARRANTY } from '@/lib/site-policy'

interface ProductRow {
  brand: string; slug: string; name: string; model: string | null; year: string | null;
  category: string | null; price: string | number | null; availability: string | null; quantity: number | null;
}
export interface ChatCatalogPart {
  name: string; year: string; model: string; brandLabel: string; category: string; price: number | null;
  url: string; warranty: string; shipping: string; availability: string; compatibility: string;
}

const visible = `NOT COALESCE(o.hidden,false)
  AND (m.publication_state='published' OR (
    COALESCE(m.publication_state,'legacy')<>'unpublished'
    AND (NOT $1::boolean OR (m.source='upload' AND m.updated_at>$2::timestamptz))
  )) AND m.brand=ANY($3::text[])`
const categorySql = `CASE WHEN lower(COALESCE(m.category,'')) LIKE '%trans%' THEN 'transmission'
  WHEN lower(COALESCE(m.category,'')) LIKE '%engine%' OR lower(COALESCE(m.category,'')) LIKE '%motor%' THEN 'engine'
  ELSE COALESCE(m.category,'') END`
const from = 'FROM manual_products m LEFT JOIN product_overrides o ON o.brand=m.brand AND o.slug=m.slug'
const fields = `m.brand,m.slug,COALESCE(NULLIF(o.title,''),m.name) AS name,m.model,m.year,${categorySql} AS category,
  COALESCE(o.price,m.price) AS price,COALESCE(NULLIF(o.availability,''),m.availability) AS availability,m.quantity`
const stopWords = new Set(['a', 'an', 'and', 'do', 'for', 'have', 'i', 'my', 'need', 'of', 'the', 'used', 'with', 'you'])
const literal = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`

function part(row: ProductRow): ChatCatalogPart {
  const price = row.price === null ? null : Number(row.price)
  const stock = (row.availability || '').toLowerCase().replace(/[\s-]+/g, '_')
  const quantity = row.quantity === null ? null : Number(row.quantity)
  const availability = quantity === 0 || ['out_of_stock', 'outofstock', 'sold_out'].includes(stock) ? 'out of stock'
    : stock === 'backorder' ? 'backorder' : stock === 'preorder' ? 'preorder'
      : ['in_stock', 'instock'].includes(stock) || (quantity !== null && Number.isFinite(quantity) && quantity > 0) ? 'in stock'
        : 'call for availability'
  return {
    name: row.name, year: row.year || '', model: row.model || '', brandLabel: getBrandLabel(row.brand), category: row.category || '',
    price: price !== null && Number.isFinite(price) && price > 0 ? price : null,
    url: getBrandProductUrl(row.brand, { canonicalSlug: encodeURIComponent(row.slug) }),
    warranty: USED_WARRANTY, shipping: SHIPPING.label, availability, compatibility: '',
  }
}

/** Bounded current reads; never use archived popularity data or process-global overlays.
 * Every row is checked for publication and hide state in the SQL that reads its public values.
 * Any storage failure propagates, so callers cannot mistake an outage for an empty catalog.
 */
export async function getPublicChatCatalog(input: { query?: string; make?: string; category?: 'engine' | 'transmission' } = {}) {
  const query = (input.query || '').trim().slice(0, 120), make = (input.make || '').trim().slice(0, 60)
  const brand = make ? resolveMake(make) || '__unknown_brand__' : null
  const terms = query.toLowerCase().split(/\s+/).filter(word => word && !stopWords.has(word)).slice(0, 12)
    .map(word => literal(resolveMake(word) || word))
  const base = [UPLOADED_ONLY_CATALOG, CATALOG_RESET_AT, BRAND_DIRECTORY.map(item => item.slug)]
  const filtered = `${visible} AND ($4::text IS NULL OR m.brand=$4) AND ($5::text IS NULL OR (${categorySql})=$5)`
  const [hits, current, counts] = await Promise.all([
    query || make || input.category ? pool.query<ProductRow>(
      `SELECT ${fields} ${from} WHERE ${filtered}
        AND NOT EXISTS (SELECT 1 FROM unnest($6::text[]) AS search(term)
          WHERE concat_ws(' ',m.brand,COALESCE(NULLIF(o.title,''),m.name),m.model,m.year,m.category,m.slug) NOT ILIKE search.term ESCAPE '\\')
       ORDER BY m.updated_at DESC,m.brand,m.slug LIMIT 12`, [...base, brand, input.category || null, terms],
    ) : Promise.resolve({ rows: [] as ProductRow[] }),
    pool.query<ProductRow>(`SELECT ${fields} ${from} WHERE ${filtered} ORDER BY m.updated_at DESC,m.brand,m.slug LIMIT 8`, [...base, brand, input.category || null]),
    pool.query<{ brand: string; count: string | number }>(`SELECT m.brand,count(*) AS count ${from} WHERE ${visible} GROUP BY m.brand ORDER BY count(*) DESC,m.brand LIMIT 30`, base),
  ])
  return {
    hits: hits.rows.map(part),
    // Keep the existing API key; this list represents current records, not measured popularity.
    popular: current.rows.map(part),
    brands: counts.rows.map(row => ({ label: getBrandLabel(row.brand), slug: row.brand, count: Number(row.count), url: `/brands/${row.brand}` })),
    source: 'published_catalog' as const, checkedAt: new Date().toISOString(),
  }
}
