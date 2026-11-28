import type { MetadataRoute } from 'next'
import { PART_CATEGORIES, CAR_MAKES } from '@/lib/data'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { PUBLIC_SITE_URL } from '@/lib/indexing-policy'

function slugify(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

export default function sitemap(): MetadataRoute.Sitemap {
  // Main pages
  const mainPages = [
    '',
    '/about',
    '/contact',
    '/quote',
    '/ai-search',
    '/inventory',
    '/blog',
    '/parts-guides',
    '/makes',
    '/used-engines',
    '/used-transmissions',
    '/privacy-policy',
    '/terms',
    '/return-policy',
    '/shipping-policy',
    '/disclaimer',
    '/cookie-policy',
    '/acceptable-use',
    '/sitemap-page',
  ]

  // Parts category pages
  const partsCategories = [
    '/used-engines-parts',
    '/used-transmissions-parts',
    '/used-drivetrain-parts',
    '/used-electrical-parts',
    '/used-cooling-parts',
    '/used-brakes-parts',
    '/used-suspension-parts',
    '/used-body-parts',
    '/used-exhaust-parts',
  ]

  // Dynamic category pages (engines and transmissions redirect to /brands, so
  // only their individual part pages are listed)
  const REDIRECTED_CATEGORIES = new Set(['engines', 'transmissions'])
  const categoryPages = PART_CATEGORIES.filter((cat) => !REDIRECTED_CATEGORIES.has(cat.id)).map(
    (cat) => `/parts/${cat.id}`,
  )

  // Individual part pages (all parts from all categories)
  const partPages = PART_CATEGORIES.flatMap((cat) =>
    cat.parts.map((part) => `/parts/${cat.id}/${slugify(part)}`)
  )

  // Make pages
  const makePages = CAR_MAKES.map((make) => `/makes/${slugify(make)}`)

  // Brand directory + per-brand catalog pages. Individual brand product URLs
  // come only from current publication state in /sitemaps/<brand>. The old
  // bundled Acura sheet includes retired products and is not an indexing source.
  const brandPages = ['/brands', ...BRAND_DIRECTORY.map((b) => `/brands/${b.slug}`)]

  // De-duplicate the final route set so every canonical URL appears once.
  const allUrls = [...new Set([
    ...mainPages,
    ...partsCategories,
    ...categoryPages,
    ...partPages,
    ...makePages,
    ...brandPages,
  ])]

  return allUrls.map((url) => ({
    url: `${PUBLIC_SITE_URL}${url}`,
    // No authoritative per-page edit date is available for these static pages.
    changeFrequency:
      url === ''
        ? 'daily'
        : url.includes('/parts/') || url.startsWith('/acura/') || url.startsWith('/brands')
          ? 'weekly'
          : 'monthly',
    priority:
      url === ''
        ? 1
        : url.includes('/parts/') || url.startsWith('/acura/') || url.startsWith('/brands')
          ? 0.8
          : 0.6,
  }))
}
