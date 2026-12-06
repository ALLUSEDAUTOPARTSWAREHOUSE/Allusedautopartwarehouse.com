import { knowledgeValuesSchema, type KnowledgeArticle, type KnowledgeDocument } from '@/lib/knowledge-policy'
import type { PortalCatalogProduct, PortalCatalogResult } from '@/lib/portal-catalog-policy'
import { isProductImageUrl } from '@/lib/product-editor-policy'

export const portalButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'
export const portalInput = 'min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-60'
export const roleLabels = { sales_agent: 'Sales', support_team: 'Support', buying_team: 'Buying', finance_team: 'Finance', developer_team: 'Development' }
export const portalDate = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Not recorded'
export const catalogPrice = (value: number | null) => value === null ? 'Quote required' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value)
export const availabilityLabels = { in_stock: 'In stock', out_of_stock: 'Out of stock', backorder: 'Backorder' }
export const versionIsValid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const articleIdIsValid = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value)

export class PortalRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export async function portalRequest(url: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(45000),
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new PortalRequestError(typeof result?.error === 'string' ? result.error : 'The requested portal record is unavailable.', response.status)
  return result
}
export function isKnowledgeArticle(value: unknown): value is KnowledgeArticle {
  if (!value || typeof value !== 'object') return false
  const row = value as KnowledgeArticle
  const { title, category, partType, brand, summary, content, audience, sourceLabel } = row
  return articleIdIsValid(row.id) && (row.origin === 'builtin' || row.origin === 'managed') && row.status === 'published'
    && typeof row.version === 'string' && knowledgeValuesSchema.safeParse({ title, category, partType, brand, summary, content, audience, sourceLabel }).success
}
export function isKnowledgeDocument(value: unknown): value is KnowledgeDocument {
  if (!value || typeof value !== 'object') return false
  const row = value as KnowledgeDocument
  return /^[0-9a-f-]{36}$/i.test(row.id) && row.origin === 'managed' && versionIsValid(row.version)
    && ['draft', 'published', 'unpublished'].includes(row.status) && knowledgeValuesSchema.safeParse(row.values).success
    && (row.draft === null || knowledgeValuesSchema.safeParse(row.draft).success) && typeof row.updatedAt === 'string'
}
export function isCatalogProduct(value: unknown): value is PortalCatalogProduct {
  if (!value || typeof value !== 'object') return false
  const row = value as PortalCatalogProduct
  return typeof row.brand === 'string' && /^[a-z0-9-]+$/.test(row.brand) && typeof row.slug === 'string' && /^[a-z0-9-]+$/i.test(row.slug)
    && [row.brandLabel, row.title, row.description, row.condition, row.category, row.model, row.year].every(value => typeof value === 'string')
    && (row.price === null || (Number.isFinite(row.price) && row.price >= 0))
    && (row.quantity === null || (Number.isSafeInteger(row.quantity) && row.quantity >= 0))
    && Object.hasOwn(availabilityLabels, row.availability) && Array.isArray(row.images) && row.images.every(value => typeof value === 'string')
    && Boolean(row.image && typeof row.image.src === 'string' && typeof row.image.fallbackSrc === 'string' && typeof row.image.generatedSrc === 'string' && typeof row.image.illustrative === 'boolean')
}
export async function readPortalCatalog(url: string): Promise<PortalCatalogResult> {
  const result = await portalRequest(url) as PortalCatalogResult
  const page = Number(new URL(url, 'https://auapw.invalid').searchParams.get('page') || 1)
  if (!result || !Array.isArray(result.products) || !result.products.every(isCatalogProduct) || result.products.length > 20
    || !Array.isArray(result.brands) || !result.brands.every(brand => brand && typeof brand.slug === 'string' && /^[a-z0-9-]+$/.test(brand.slug) && typeof brand.label === 'string' && Number.isSafeInteger(brand.count) && brand.count >= 0)
    || result.page !== page || result.pageSize !== 20 || typeof result.hasMore !== 'boolean' || typeof result.checkedAt !== 'string') {
    throw new Error('The published catalog could not be verified. No availability, price or empty result is inferred.')
  }
  return result
}
export function safeCatalogImage(value: string) {
  return isProductImageUrl(value) || /^\/api\/product-image\/[a-z0-9-]+\/[a-z0-9-]+(?:\?v=\d+)?$/i.test(value) ? value : null
}
