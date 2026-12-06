import 'server-only'
import type { Pool } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import { BRAND_DIRECTORY, getBrandLabel, getProductDisplayImage, resolveBrandPartImage } from '@/lib/brand-catalog'
import { CATALOG_RESET_AT, UPLOADED_ONLY_CATALOG } from '@/lib/catalog-reset-policy'
import { getLiveManualProduct, primeManualOverlay } from '@/lib/manual-products'
import { PortalAccessError, requirePortalEmployee, verifyPortalEmployee } from '@/lib/portal-employee'
import { portalCatalogQuerySchema, type PortalCatalogProduct, type PortalCatalogResult } from '@/lib/portal-catalog-policy'

type Dependencies = {
  database: Pick<Pool, 'query'>; admin: () => Promise<AdminSession | null>; staff: () => Promise<StaffSession | null>;
  product?: typeof getLiveManualProduct; prime?: typeof primeManualOverlay; now?: () => Date
}
export class PortalCatalogError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_CATALOG_QUERY') { super(message); this.name = 'PortalCatalogError' }
}
const knownBrand = (brand: string) => BRAND_DIRECTORY.some(item => item.slug === brand)
const literal = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`
const visible = `COALESCE(o.hidden,false)=false AND COALESCE(to_jsonb(m)->>'publication_state','legacy') <> 'unpublished'
  AND (COALESCE(to_jsonb(m)->>'publication_state','legacy')='published' OR $1=false OR (m.source='upload' AND m.updated_at>$2::timestamptz))`
function failure(error: unknown): never {
  if (error instanceof PortalCatalogError || error instanceof PortalAccessError) throw error
  throw new PortalCatalogError('The current published catalog could not be verified. This is not evidence that the catalog is empty.', 503, 'CATALOG_UNAVAILABLE')
}
export function createPortalCatalogService(deps: Dependencies) {
  const product = deps.product || getLiveManualProduct, prime = deps.prime || primeManualOverlay, now = deps.now || (() => new Date())
  async function authorize() { const person = await requirePortalEmployee(false, deps); await verifyPortalEmployee(deps.database, person) }
  async function detail(brand: string, slug: string): Promise<PortalCatalogProduct | null> {
    const saved = await product(brand, slug)
    if (!saved) return null
    const image = getProductDisplayImage(brand, saved)
    return { brand, brandLabel: getBrandLabel(brand), slug: saved.canonicalSlug, title: saved.name, description: saved.description || '',
      price: saved.price > 0 ? saved.price : null, images: saved.images?.length ? saved.images : saved.imageUrl ? [saved.imageUrl] : [],
      availability: saved.stockQuantity === 0 || saved.availability?.includes('out') ? 'out_of_stock' : saved.availability?.includes('back') ? 'backorder' : 'in_stock',
      quantity: typeof saved.stockQuantity === 'number' ? saved.stockQuantity : null, condition: saved.condition || 'used', category: saved.category,
      model: saved.model, year: saved.year, image: { ...image, fallbackSrc: resolveBrandPartImage(saved) },
    }
  }
  async function portalCatalogIndex(raw: unknown = {}): Promise<PortalCatalogResult> {
    try {
      await authorize()
      const parsed = portalCatalogQuerySchema.safeParse(raw)
      if (!parsed.success) throw new PortalCatalogError('Use a supported brand, search and page.')
      const input = parsed.data
      if (input.brand && !knownBrand(input.brand)) throw new PortalCatalogError('Choose a supported brand.')
      const [counts, result] = await Promise.all([
        deps.database.query(`SELECT m.brand,count(*)::int AS count FROM public.manual_products m LEFT JOIN public.product_overrides o ON o.brand=m.brand AND o.slug=m.slug WHERE ${visible} AND m.brand = ANY($3::text[]) GROUP BY m.brand`, [UPLOADED_ONLY_CATALOG, CATALOG_RESET_AT, BRAND_DIRECTORY.map(item => item.slug)]),
        deps.database.query(`SELECT m.brand,m.slug FROM public.manual_products m LEFT JOIN public.product_overrides o ON o.brand=m.brand AND o.slug=m.slug
          WHERE ${visible} AND m.brand = ANY($6::text[]) AND ($3::text IS NULL OR m.brand=$3)
            AND ($4::text IS NULL OR COALESCE(o.title,m.name) ILIKE $4 OR m.model ILIKE $4 OR m.year ILIKE $4 OR m.category ILIKE $4 OR m.slug ILIKE $4)
          ORDER BY m.brand,m.slug LIMIT 21 OFFSET $5`, [UPLOADED_ONLY_CATALOG, CATALOG_RESET_AT, input.brand || null, input.q ? literal(input.q) : null, (input.page - 1) * 20, BRAND_DIRECTORY.map(item => item.slug)]),
      ])
      const rows = result.rows.filter(row => knownBrand(String(row.brand)))
      await Promise.all([...new Set(rows.slice(0, 20).map(row => String(row.brand)))].map(brand => prime(brand)))
      const products = (await Promise.all(rows.slice(0, 20).map(row => detail(String(row.brand), String(row.slug))))).filter((item): item is PortalCatalogProduct => item !== null)
      const byBrand = new Map(counts.rows.map(row => [String(row.brand), Number(row.count)]))
      return { products, brands: BRAND_DIRECTORY.map(({ slug, label }) => ({ slug, label, count: byBrand.get(slug) || 0 })), page: input.page, hasMore: rows.length > 20, pageSize: 20, checkedAt: now().toISOString() }
    } catch (error) { return failure(error) }
  }
  async function portalCatalogProduct(brand: string, slug: string): Promise<PortalCatalogProduct | null> {
    try {
      await authorize()
      if (!knownBrand(brand) || !/^[a-z0-9-]{1,500}$/i.test(slug)) throw new PortalCatalogError('Choose a valid catalog product.')
      await prime(brand)
      return await detail(brand, slug)
    } catch (error) { return failure(error) }
  }
  return { portalCatalogIndex, portalCatalogProduct }
}
export const { portalCatalogIndex, portalCatalogProduct } = createPortalCatalogService({ database: pool, admin: getAdminSession, staff: getStaffSession })
