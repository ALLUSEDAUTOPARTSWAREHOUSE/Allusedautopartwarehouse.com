import type { MetadataRoute } from 'next'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { PUBLIC_SITE_URL } from '@/lib/indexing-policy'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        // Product images are served from /api/product-image and referenced by
        // the product JSON-LD and the Google Shopping feed, so crawlers need them.
        allow: ['/', '/api/product-image/'],
        // Private pages return X-Robots-Tag: noindex. Do not disallow those
        // paths here: crawlers need to fetch the unauthenticated response to
        // see that instruction. Authentication continues to protect records.
        disallow: ['/api/', '/eve/'],
      },
    ],
    sitemap: [
      `${PUBLIC_SITE_URL}/sitemap.xml`,
      ...BRAND_DIRECTORY.map((brand) => `${PUBLIC_SITE_URL}/sitemaps/${brand.slug}`),
    ],
  }
}
