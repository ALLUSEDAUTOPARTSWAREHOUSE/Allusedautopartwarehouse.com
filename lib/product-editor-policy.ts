import { z } from 'zod'

export type ProductEditorTarget = { kind: 'catalog'; brand: string; slug: string } | { kind: 'listing'; id: string }
export type ProductEditorValues = {
  title: string; description: string; price: number | null; images: string[]; category: string;
  model: string; year: string; availability: 'in_stock' | 'out_of_stock' | 'backorder';
  quantity: number | null; condition: string; brand: string; excludeFromFeed: boolean
}
export type ProductEditorDocument = {
  target: ProductEditorTarget; version: string; values: ProductEditorValues; draft: ProductEditorValues | null;
  publication: { published: boolean; publicPath: string | null; source: string };
  brandOptions: { slug: string; label: string }[];
  image: { src: string; generatedSrc: string; fallbackSrc: string; illustrative: boolean };
  warnings: string[]
}

/** URLs are used only as public browser images; the editor never fetches arbitrary URLs. */
export function isProductImageUrl(value: string): boolean {
  if (!value || value.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return false
  if (value.startsWith('/')) return /^\/(?:product-images|images|uploads)\/[A-Za-z0-9_./-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(value) && !value.includes('..')
  try {
    const url = new URL(value), host = url.hostname.toLowerCase().replace(/\.$/, '')
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && (!url.port || url.port === '443')
      && host.includes('.') && !host.endsWith('.localhost') && !host.endsWith('.local')
      && !/^\d+(?:\.\d+){3}$/.test(host) && !host.startsWith('[')
  } catch { return false }
}

const brand = z.string().max(60).regex(/^[a-z0-9-]*$/)
export const productEditorTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('catalog'), brand: brand.min(1), slug: z.string().min(1).max(500).regex(/^[a-z0-9-]+$/i) }).strict(),
  z.object({ kind: z.literal('listing'), id: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/) }).strict(),
])
export const productEditorValuesSchema = z.object({
  title: z.string().trim().min(2).max(150), description: z.string().trim().max(8000),
  price: z.number().finite().positive().max(1_000_000).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'Use at most two decimal places.').nullable(),
  images: z.array(z.string().trim().refine(isProductImageUrl, 'Use a public HTTPS image URL or a supported site image path.')).max(8).refine(values => new Set(values).size === values.length, 'Remove duplicate images.'),
  category: z.string().trim().min(1).max(100), model: z.string().trim().max(160), year: z.string().trim().max(80),
  availability: z.enum(['in_stock', 'out_of_stock', 'backorder']), quantity: z.number().int().min(0).max(1_000_000).nullable(),
  condition: z.string().trim().min(1).max(80), brand, excludeFromFeed: z.boolean(),
}).strict().refine(values => values.quantity !== 0 || values.availability !== 'in_stock', 'A zero quantity cannot be marked in stock.')
export const productEditorMutationSchema = z.object({
  target: productEditorTargetSchema, requestId: z.string().uuid(), expectedVersion: z.string().regex(/^[a-f0-9]{64}$/),
  intent: z.enum(['save_draft', 'publish', 'unpublish']), values: productEditorValuesSchema.optional(),
}).strict().refine(input => input.intent === 'unpublish' || input.values !== undefined, 'Include the reviewed product values.')

export function productEditorPath(target: ProductEditorTarget): string {
  return target.kind === 'catalog' ? `/admin/products/${encodeURIComponent(target.brand)}/${encodeURIComponent(target.slug)}` : `/admin/products/listing/${encodeURIComponent(target.id)}`
}
