import "server-only"
import { BRAND_DIRECTORY, getBrandProductUrl, loadBrandCatalog } from "@/lib/brand-catalog"
import { UPLOADED_ONLY_CATALOG } from '@/lib/catalog-reset-policy'
import { resolveUploadedProductLink } from '@/lib/uploaded-product-link'

function normalize(value: string): string {
  return decodeURIComponent(value).toLowerCase().replace(/[^a-z0-9-]/g, "")
}

export async function resolveLegacyProductUrl(id: string): Promise<string | null> {
  let target: string
  try { target = normalize(id) } catch { return null }
  const current = await resolveUploadedProductLink(target)
    ?? (target.startsWith('manual-') ? await resolveUploadedProductLink(target.slice(7)) : null)
  if (current) return current
  // The in-memory legacy index may predate an unpublish. Never revive it while
  // the site's replacement-upload policy requires live database visibility.
  if (UPLOADED_ONLY_CATALOG) return null
  for (const brand of BRAND_DIRECTORY) {
    const catalog = loadBrandCatalog(brand.slug)
    const product = catalog?.products.find((item) => {
      const candidates = [item.canonicalSlug, item.slug, item.mpn, item.partNumber]
      return candidates.some((candidate) => normalize(candidate || "") === target)
    })
    if (product) return getBrandProductUrl(brand.slug, product)
  }
  return null
}
