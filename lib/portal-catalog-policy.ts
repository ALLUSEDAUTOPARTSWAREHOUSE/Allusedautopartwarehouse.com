export type PortalCatalogProduct = {
  brand: string; brandLabel: string; slug: string; title: string; description: string; price: number | null;
  images: string[]; availability: 'in_stock' | 'out_of_stock' | 'backorder'; quantity: number | null;
  condition: string; category: string; model: string; year: string;
  image: { src: string; generatedSrc: string; fallbackSrc: string; illustrative: boolean }
}
export type PortalCatalogResult = {
  products: PortalCatalogProduct[]; brands: { slug: string; label: string; count: number }[]; page: number; hasMore: boolean; pageSize: 20; checkedAt: string
}
import { z } from 'zod'

export const portalCatalogQuerySchema = z.object({
  q: z.string().trim().max(120).default(''), brand: z.string().max(60).regex(/^[a-z0-9-]+$/).optional(),
  page: z.number().int().min(1).max(1000).default(1),
}).strict()
