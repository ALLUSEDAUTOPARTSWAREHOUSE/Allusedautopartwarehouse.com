'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import useSWR from 'swr'
import { ArrowLeft, BookOpen, Car, ChevronLeft, ChevronRight, ImageIcon, RefreshCw, Search } from 'lucide-react'
import type { PortalCatalogProduct } from '@/lib/portal-catalog-policy'
import { availabilityLabels, catalogPrice, isCatalogProduct, portalButton, portalDate, portalInput, portalRequest, readPortalCatalog, safeCatalogImage } from './portal-helpers'

function catalogUrl(brand: string, q: string, page = 1) {
  const params = new URLSearchParams({ page: String(page) })
  if (brand) params.set('brand', brand)
  if (q) params.set('q', q)
  return `/staff/catalog?${params}`
}
function productUrl(product: PortalCatalogProduct) { return `/staff/catalog/${encodeURIComponent(product.brand)}/${encodeURIComponent(product.slug)}` }

export function CatalogPhoto({ src, fallbackSrc, alt, illustrative, compact = false }: { src: string; fallbackSrc: string; alt: string; illustrative: boolean; compact?: boolean }) {
  const [failed, setFailed] = useState(false)
  const primary = safeCatalogImage(src)
  const fallback = safeCatalogImage(fallbackSrc)
  const visible = failed ? fallback : primary || fallback
  const illustration = illustrative || failed || !primary
  const [fallbackFailed, setFallbackFailed] = useState(false)
  return <div className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/30 ${compact ? 'h-24 w-28 shrink-0' : 'aspect-square w-full'}`}>
    {visible && !fallbackFailed ? <Image src={visible} alt={illustration ? `Illustrative reference for ${alt}` : alt} fill unoptimized sizes={compact ? '112px' : '(max-width: 1024px) 100vw, 50vw'} className="object-contain p-3" onError={() => { if (failed || !primary || visible === fallback) setFallbackFailed(true); else setFailed(true) }} /> : <div className="flex flex-col items-center gap-2 p-4 text-center text-xs text-muted-foreground"><ImageIcon className="size-8" aria-hidden="true" /><span>Image unavailable</span></div>}
    {illustration && !compact && visible && !fallbackFailed ? <p className="absolute inset-x-0 bottom-0 bg-background/90 p-3 text-center text-xs text-muted-foreground">Illustrative reference image. It is not verified as the actual supplied unit.</p> : null}
  </div>
}

export function PortalCatalog({ brand = '', q = '', page = 1 }: { brand?: string; q?: string; page?: number }) {
  const params = new URLSearchParams({ page: String(page) })
  if (brand) params.set('brand', brand)
  if (q) params.set('q', q)
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/portal/catalog?${params}`, readPortalCatalog, { shouldRetryOnError: false })
  const current = error ? null : data
  return <section aria-label="Published product catalog" className="space-y-6">
    <form action="/staff/catalog" method="get" aria-label="Search published catalog" className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_2fr_auto]">
      <label className="space-y-1.5 text-xs font-medium">Vehicle brand<select name="brand" defaultValue={brand} className={portalInput}><option value="">All brands</option>{current?.brands.map(item => <option key={item.slug} value={item.slug}>{item.label}</option>)}{brand && !current?.brands.some(item => item.slug === brand) ? <option value={brand}>{brand}</option> : null}</select></label>
      <label className="space-y-1.5 text-xs font-medium">Product search<input name="q" defaultValue={q} maxLength={120} placeholder="Engine, transmission, model, year or part title" className={portalInput} /></label>
      <button type="submit" className={`${portalButton} self-end border-primary bg-primary text-primary-foreground hover:bg-primary/90`}><Search className="size-4" aria-hidden="true" />Search catalog</button>
    </form>
    {error ? <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5" role="alert"><p className="text-sm text-destructive">{error instanceof Error ? error.message : 'The current catalog is unavailable.'} Stock and pricing have not been inferred.</p><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={`${portalButton} mt-3`}>Retry catalog lookup</button></div> : isLoading || !current ? <p className="p-5 text-sm text-muted-foreground" role="status">Loading the published brand catalog…</p> : <>
      <section aria-labelledby="portal-brands-title"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 id="portal-brands-title" className="text-lg font-semibold">Browse by brand</h2><span className="text-xs text-muted-foreground">Published catalog checked {portalDate(current.checkedAt)}</span></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {current.brands.map(item => <Link key={item.slug} href={catalogUrl(item.slug, q)} aria-current={brand === item.slug ? 'page' : undefined} className={`rounded-xl border bg-card p-4 transition-colors hover:border-primary/60 ${brand === item.slug ? 'border-primary ring-1 ring-primary/20' : 'border-border'}`}><Car className="size-5 text-primary" aria-hidden="true" /><span className="mt-3 block font-semibold">{item.label}</span><span className="mt-1 block text-xs text-muted-foreground">{item.count.toLocaleString()} published parts</span></Link>)}
      </div></section>
      <section className="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="portal-products-title">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div><h2 id="portal-products-title" className="text-lg font-semibold">{current.brands.find(item => item.slug === brand)?.label || 'All brands'} · Product index</h2><p className="mt-1 text-xs text-muted-foreground">{current.products.length} results on page {current.page}. Product records open inside this portal.</p></div><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={portalButton}><RefreshCw className="size-4" aria-hidden="true" />Refresh products</button></header>
        <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr>{['Product', 'Brand', 'Category', 'Model', 'Year', 'Recorded price (USD)', 'Availability', 'Quantity', 'Condition'].map(label => <th key={label} scope="col" className="border-b border-border px-4 py-3">{label}</th>)}</tr></thead><tbody>{current.products.map(product => <tr key={`${product.brand}/${product.slug}`} className="border-b border-border last:border-0"><td className="max-w-sm px-4 py-4 align-top"><Link href={productUrl(product)} className="font-semibold text-primary underline underline-offset-2">{product.title}</Link><span className="mt-1 block break-all font-mono text-[11px] text-muted-foreground">{product.slug}</span></td><td className="px-4 py-4 align-top">{product.brandLabel}</td><td className="px-4 py-4 align-top">{product.category || 'Not recorded'}</td><td className="px-4 py-4 align-top">{product.model || 'Not recorded'}</td><td className="px-4 py-4 align-top">{product.year || 'Not recorded'}</td><td className="whitespace-nowrap px-4 py-4 align-top font-medium">{catalogPrice(product.price)}</td><td className="px-4 py-4 align-top">{availabilityLabels[product.availability]}</td><td className="px-4 py-4 align-top tabular-nums">{product.quantity ?? 'Unspecified'}</td><td className="px-4 py-4 align-top">{product.condition || 'Not recorded'}</td></tr>)}</tbody></table></div>
        {!current.products.length ? <p className="p-6 text-sm text-muted-foreground">No published products matched this brand and search. This result does not establish supplier availability or a substitute part.</p> : null}
        <nav aria-label="Product index pages" className="flex items-center justify-between gap-3 border-t border-border p-4">{page > 1 ? <Link href={catalogUrl(brand, q, page - 1)} className={portalButton}><ChevronLeft className="size-4" aria-hidden="true" />Previous</Link> : <span className="text-xs text-muted-foreground">First page</span>}<span className="text-xs text-muted-foreground">Page {page}</span>{current.hasMore && page < 1000 ? <Link href={catalogUrl(brand, q, page + 1)} className={portalButton}>Next<ChevronRight className="size-4" aria-hidden="true" /></Link> : <span className="text-xs text-muted-foreground">No more results</span>}</nav>
      </section>
    </>}
  </section>
}

async function readProduct(url: string): Promise<PortalCatalogProduct> {
  const data = await portalRequest(url) as { product?: unknown }
  const query = new URL(url, 'https://auapw.invalid').searchParams
  if (!data || !isCatalogProduct(data.product) || data.product.brand !== query.get('brand') || data.product.slug !== query.get('slug')) throw new Error('This exact published product could not be verified. Its price, fitment and stock have not been inferred.')
  return data.product
}

export function PortalProductDetail({ brand, slug }: { brand: string; slug: string }) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/portal/catalog?${new URLSearchParams({ brand, slug })}`, readProduct, { shouldRetryOnError: false })
  const [imageIndex, setImageIndex] = useState(0)
  if (error) return <section className="rounded-xl border border-destructive/30 bg-destructive/5 p-6"><Link href={catalogUrl(brand, '')} className="text-sm text-primary underline">Return to this brand</Link><p className="mt-4 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'This product is unavailable for your current account.'}</p><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={`${portalButton} mt-4`}>Refresh exact product</button></section>
  if (isLoading || !data) return <p className="rounded-xl border border-border p-6 text-sm text-muted-foreground" role="status">Loading the exact published product…</p>
  const images = data.images.length ? data.images : [data.image.src]
  const selectedImage = images[Math.min(imageIndex, images.length - 1)]
  return <article className="space-y-6" aria-labelledby="portal-product-title">
    <nav aria-label="Product location" className="flex flex-wrap items-center gap-2 text-sm"><Link href="/staff/catalog" className="text-primary underline">Catalog</Link><ChevronRight className="size-3" aria-hidden="true" /><Link href={catalogUrl(data.brand, '')} className="text-primary underline">{data.brandLabel}</Link><ChevronRight className="size-3" aria-hidden="true" /><span className="text-muted-foreground">Product record</span></nav>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section aria-label="Product image gallery" className="space-y-3"><CatalogPhoto key={selectedImage} src={selectedImage} fallbackSrc={data.image.fallbackSrc} alt={data.title} illustrative={!data.images.length && data.image.illustrative} />{images.length > 1 ? <div className="flex flex-wrap gap-2">{images.map((src, index) => <button key={`${index}:${src}`} type="button" onClick={() => setImageIndex(index)} aria-label={`Show product image ${index + 1}`} aria-pressed={index === imageIndex} className={`rounded-xl border-2 p-1 ${index === imageIndex ? 'border-primary' : 'border-transparent'}`}><CatalogPhoto src={src} fallbackSrc={data.image.fallbackSrc} alt={`${data.title}, image ${index + 1}`} illustrative={false} compact /></button>)}</div> : null}</section>
      <section className="rounded-xl border border-border bg-card p-5 sm:p-7"><p className="text-xs font-semibold uppercase tracking-wide text-primary">{data.brandLabel} · Published catalog record</p><h1 id="portal-product-title" className="mt-3 text-3xl font-bold leading-tight">{data.title}</h1><div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-3xl font-bold">{catalogPrice(data.price)}</p><span className="rounded-full border border-border bg-muted px-3 py-1.5 text-xs font-semibold">{availabilityLabels[data.availability]}</span></div><p className="mt-2 text-xs leading-5 text-muted-foreground">{data.price === null ? 'The catalog has no confirmed selling price. Obtain a recorded quote before promising a price.' : 'Recorded selling price in USD.'} Availability is a saved catalog status; it does not reserve a unit.</p>
        <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 text-sm">{[['Brand', data.brandLabel], ['Category', data.category], ['Vehicle model', data.model], ['Year / range', data.year], ['Condition', data.condition], ['Quantity', data.quantity === null ? 'Unspecified' : String(data.quantity)]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value || 'Not recorded'}</dd></div>)}</dl>
        <div className="mt-6 border-t border-border pt-5"><h2 className="text-base font-semibold">Recorded description</h2><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">{data.description || 'No description is recorded for this product.'}</p></div>
        <p className="mt-5 rounded-lg bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">Confirm the exact vehicle, part code and documented compatibility before confirming a match. Model or year text alone is not fitment evidence.</p>
        <div className="mt-5 flex flex-wrap gap-2"><a href="#product-ai" className={`${portalButton} border-primary text-primary`}>Ask the product assistant</a><Link href={`/staff/knowledge?brand=${encodeURIComponent(data.brand)}`} className={portalButton}><BookOpen className="size-4" aria-hidden="true" />Related guidance</Link><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={portalButton}><RefreshCw className="size-4" aria-hidden="true" />Refresh product</button></div>
        <p className="mt-4 break-all font-mono text-[11px] text-muted-foreground">Exact reference: {data.brand}/{data.slug}</p>
      </section>
    </div>
    <Link href={catalogUrl(data.brand, '')} className="inline-flex items-center gap-2 text-sm text-primary underline"><ArrowLeft className="size-4" aria-hidden="true" />Back to {data.brandLabel} products</Link>
  </article>
}
