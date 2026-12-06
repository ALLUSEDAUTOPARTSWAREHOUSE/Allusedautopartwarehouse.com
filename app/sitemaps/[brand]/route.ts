import { NextResponse } from 'next/server'
import { BRAND_DIRECTORY } from '@/lib/brand-catalog'
import { PUBLIC_SITE_URL } from '@/lib/indexing-policy'
import { listProductSitemapEntries, MAX_PRODUCT_SITEMAP_PAGES, PRODUCT_SITEMAP_PAGE_SIZE } from '@/lib/sitemap-products'

export const dynamic = 'force-dynamic'

// A page of 10,000 bounded URLs stays comfortably below both protocol limits:
// 50,000 URLs and 50 MiB uncompressed. Larger brands expose a sitemap index.
const XML_PREFIX = '<?xml version="1.0" encoding="UTF-8"?>'
const XML_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function GET(request: Request, { params }: { params: Promise<{ brand: string }> }) {
  const { brand } = await params
  const entry = BRAND_DIRECTORY.find((b) => b.slug === brand)
  if (!entry) {
    return new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  }

  const values = new URL(request.url).searchParams.getAll('page')
  const rawPage = values[0]
  if (values.length > 1 || (rawPage !== undefined && (!/^[1-9]\d{0,5}$/.test(rawPage) || Number(rawPage) > MAX_PRODUCT_SITEMAP_PAGES))) {
    return new NextResponse('Invalid sitemap page', { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const page = rawPage === undefined ? 1 : Number(rawPage)
    const products = await listProductSitemapEntries(entry.slug, page)
    const pageCount = Math.max(1, Math.ceil(products.total / PRODUCT_SITEMAP_PAGE_SIZE))
    if (page > pageCount) return new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

    const xml = rawPage === undefined && pageCount > 1
      ? `${XML_PREFIX}<sitemapindex xmlns="${XML_NAMESPACE}">${Array.from({ length: pageCount }, (_, index) => `<sitemap><loc>${escapeXml(`${PUBLIC_SITE_URL}/sitemaps/${entry.slug}?page=${index + 1}`)}</loc></sitemap>`).join('')}</sitemapindex>`
      : `${XML_PREFIX}<urlset xmlns="${XML_NAMESPACE}">${products.entries.map(product => `<url><loc>${escapeXml(product.url)}</loc>${product.lastModified ? `<lastmod>${escapeXml(product.lastModified)}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>0.8</priority></url>`).join('')}</urlset>`

    if (pageCount > MAX_PRODUCT_SITEMAP_PAGES || Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) throw new Error('Sitemap size limit exceeded.')
    return new NextResponse(xml, {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  } catch {
    return new NextResponse('Current product indexing data is temporarily unavailable.', {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' },
    })
  }
}
