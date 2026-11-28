'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Eye, ImageIcon, Plus, RefreshCw, Save, Send, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  isProductImageUrl, productEditorMutationSchema, productEditorValuesSchema,
  type ProductEditorDocument, type ProductEditorTarget, type ProductEditorValues,
} from '@/lib/product-editor-policy'

type Intent = 'save_draft' | 'publish' | 'unpublish'
type ProductForm = Omit<ProductEditorValues, 'price' | 'quantity'> & { price: string; quantity: string }
type Payload = { target: ProductEditorTarget; requestId: string; expectedVersion: string; intent: Intent; values?: ProductEditorValues }
type Review = { intent: 'publish' | 'unpublish'; expectedVersion: string; values?: ProductEditorValues }
const field = 'mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-60'
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} border-primary bg-primary text-primary-foreground hover:bg-primary/90`
const availabilityLabels = { in_stock: 'In stock', out_of_stock: 'Out of stock', backorder: 'Backorder' }
const FIELD_LABELS: Record<keyof ProductEditorValues, string> = {
  title: 'Product title', description: 'Description', price: 'Price in USD', images: 'Product images', category: 'Part category',
  model: 'Vehicle model', year: 'Vehicle year / range', availability: 'Catalog availability', quantity: 'Quantity', condition: 'Condition', brand: 'Brand', excludeFromFeed: 'Local Google feed exclusion',
}
function toForm(values: ProductEditorValues): ProductForm {
  return { ...values, images: values.images.length ? [...values.images] : [''], price: values.price === null ? '' : String(values.price), quantity: values.quantity === null ? '' : String(values.quantity) }
}
function sameTarget(left: ProductEditorTarget, right: ProductEditorTarget) {
  return left.kind === right.kind && (left.kind === 'catalog' && right.kind === 'catalog' ? left.brand === right.brand && left.slug === right.slug : left.kind === 'listing' && right.kind === 'listing' && left.id === right.id)
}
function targetQuery(target: ProductEditorTarget) {
  return new URLSearchParams(target.kind === 'catalog' ? { kind: 'catalog', brand: target.brand, slug: target.slug } : { kind: 'listing', id: target.id })
}
function readableValues(value: unknown): value is ProductEditorValues {
  if (!value || typeof value !== 'object') return false
  const fields = value as ProductEditorValues
  return ['title', 'description', 'category', 'model', 'year', 'condition', 'brand'].every(key => typeof fields[key as keyof ProductEditorValues] === 'string')
    && (fields.price === null || (typeof fields.price === 'number' && Number.isFinite(fields.price)))
    && (fields.quantity === null || (typeof fields.quantity === 'number' && Number.isFinite(fields.quantity)))
    && Array.isArray(fields.images) && fields.images.every(image => typeof image === 'string')
    && Object.hasOwn(availabilityLabels, fields.availability) && typeof fields.excludeFromFeed === 'boolean'
}
function validDocument(value: unknown, target: ProductEditorTarget): value is ProductEditorDocument {
  if (!value || typeof value !== 'object') return false
  const document = value as ProductEditorDocument
  return Boolean(document.target && sameTarget(document.target, target) && typeof document.version === 'string' && /^[a-f0-9]{64}$/.test(document.version)
    && readableValues(document.values) && (document.draft === null || readableValues(document.draft))
    && document.publication && typeof document.publication.published === 'boolean' && (document.publication.publicPath === null || typeof document.publication.publicPath === 'string')
    && Array.isArray(document.brandOptions) && document.brandOptions.every(brand => typeof brand.slug === 'string' && typeof brand.label === 'string')
    && document.image && Array.isArray(document.warnings) && document.warnings.every(warning => typeof warning === 'string'))
}
function publicPath(value: string | null) {
  return value && /^\/brands\/[a-z0-9-]+\/[a-z0-9-]+$/i.test(value) ? value : null
}
function previewImageUrl(value: string | undefined) {
  return value && (isProductImageUrl(value) || /^\/api\/product-image\/[a-z0-9-]+\/[a-z0-9-]+\?v=\d+$/i.test(value)) ? value : null
}
function displayValue(key: keyof ProductEditorValues, value: ProductEditorValues[keyof ProductEditorValues]) {
  if (key === 'price') return value === null ? 'Quote only' : `USD ${Number(value).toFixed(2)}`
  if (key === 'availability') return availabilityLabels[value as keyof typeof availabilityLabels]
  if (key === 'images') return (value as string[]).length ? (value as string[]).join('\n') : 'No supplied images; catalog fallback applies'
  if (key === 'excludeFromFeed') return value ? 'Excluded' : 'Included when eligible'
  return value === null || value === '' ? 'Not specified' : String(value)
}
function ImagePreview({ src, alt, illustrative }: { src: string | null; alt: string; illustrative: boolean }) {
  const [failed, setFailed] = useState(false)
  return <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-border/40 bg-muted shadow-lg">
    {src && !failed ? <Image src={src} alt={alt} fill unoptimized className="object-contain" onError={() => setFailed(true)} /> : <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground"><ImageIcon className="size-10" aria-hidden="true" /><p className="text-sm">{src ? 'This image could not be loaded. Check that its URL is publicly accessible.' : 'Add a valid product image URL to preview it.'}</p></div>}
    <span className="absolute bottom-3 left-3 rounded-full bg-card/95 px-3 py-1 text-xs font-medium shadow-sm">{illustrative ? 'Catalog illustration / fallback' : 'Product image preview'}</span>
  </div>
}
class ProductRequestError extends Error {
  constructor(message: string, readonly status?: number, readonly uncertain = false) { super(message) }
}
async function request(url: string, init?: RequestInit) {
  let response: Response
  try { response = await fetch(url, { cache: 'no-store', credentials: 'include', ...init }) } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new ProductRequestError('Confirmation was not received. The server may have saved the action. Retry the same request or reload the saved product.', undefined, true)
  }
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new ProductRequestError(typeof result?.error === 'string' ? result.error : `The request failed (HTTP ${response.status}).`, response.status, response.status >= 500)
  if (!result || typeof result !== 'object') throw new ProductRequestError('The response could not be verified. Reload the saved product before another edit.', response.status, true)
  return result
}

export function ProductDetailEditor({ target }: { target: ProductEditorTarget }) {
  const [document, setDocument] = useState<ProductEditorDocument | null>(null)
  const [form, setForm] = useState<ProductForm | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<Intent | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [retryPayload, setRetryPayload] = useState<Payload | null>(null)
  const [selectedImage, setSelectedImage] = useState(0)
  const [review, setReview] = useState<Review | null>(null)
  const [reviewConfirmed, setReviewConfirmed] = useState(false)
  const inFlight = useRef(false)
  const attempt = useRef<{ fingerprint: string; payload: Payload } | null>(null)
  const sequence = useRef(0)

  const adopt = useCallback((next: ProductEditorDocument) => {
    setDocument(next); setForm(toForm(next.draft ?? next.values)); setSelectedImage(0)
  }, [])
  const loadDocument = useCallback(async (signal?: AbortSignal) => {
    const run = ++sequence.current
    setLoading(true); setLoadError('')
    try {
      const result = await request(`/api/admin/product-editor?${targetQuery(target)}`, { signal })
      const next = result.document ?? result
      if (!validDocument(next, target)) throw new Error('This product response is incomplete or belongs to another record. No editor values could be verified.')
      if (run === sequence.current && !signal?.aborted) {
        adopt(next); attempt.current = null; setRetryPayload(null); setUncertain(false); setConflict(false); setError(''); setReview(null)
      }
    } catch (reason) {
      if (run === sequence.current && !signal?.aborted) setLoadError(reason instanceof Error ? reason.message : 'The product could not be loaded.')
    } finally { if (run === sequence.current && !signal?.aborted) setLoading(false) }
  }, [target, adopt])
  useEffect(() => {
    const controller = new AbortController()
    void loadDocument(controller.signal)
    return () => controller.abort()
  }, [loadDocument])

  async function send(payload: Payload) {
    if (inFlight.current) return
    const checked = productEditorMutationSchema.safeParse(payload)
    if (!checked.success) { setError(checked.error.issues[0]?.message ?? 'Review the product fields.'); return }
    inFlight.current = true; setBusy(payload.intent); setError(''); setNotice('')
    try {
      const result = await request('/api/admin/product-editor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!validDocument(result.document, target) || typeof result.message !== 'string') throw new ProductRequestError('The saved product result could not be verified. Check the saved record before another action.', undefined, true)
      adopt(result.document); attempt.current = null; setRetryPayload(null); setUncertain(false); setConflict(false); setReview(null); setReviewConfirmed(false)
      setNotice(result.message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The product action was not confirmed.')
      if (reason instanceof ProductRequestError) { setUncertain(reason.uncertain); setConflict(reason.status === 409); setRetryPayload(reason.uncertain ? payload : null) }
      setReview(null)
    } finally { inFlight.current = false; setBusy(null) }
  }
  function perform(intent: Intent, values?: ProductEditorValues, expectedVersion = document?.version) {
    if (!document || !expectedVersion || inFlight.current || uncertain || conflict || loadError) return
    const body = { target, expectedVersion, intent, ...(values ? { values } : {}) }
    const fingerprint = JSON.stringify(body)
    const payload = attempt.current?.fingerprint === fingerprint ? attempt.current.payload : { ...body, requestId: crypto.randomUUID() }
    attempt.current = { fingerprint, payload }
    void send(payload)
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!document || !form || inFlight.current || uncertain || conflict) return
    setError('')
    const parsed = productEditorValuesSchema.safeParse({ ...form, images: form.images.map(value => value.trim()).filter(Boolean), price: form.price.trim() ? Number(form.price) : null, quantity: form.quantity.trim() ? Number(form.quantity) : null })
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Review the product fields.'); return }
    const intent = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value
    if (intent === 'publish') {
      if (!parsed.data.brand) { setError('Choose a supported brand before publishing this inventory listing.'); return }
      if (target.kind === 'listing' && (parsed.data.price === null || parsed.data.quantity === null)) { setError('Inventory listings need a positive price and a quantity before publishing. You can save these values as a private draft first.'); return }
      setReview({ intent: 'publish', expectedVersion: document.version, values: parsed.data }); setReviewConfirmed(false)
    } else perform('save_draft', parsed.data)
  }
  function update(patch: Partial<ProductForm>) { setForm(current => current ? { ...current, ...patch } : current) }
  function moveImage(index: number, offset: number) {
    if (!form) return
    const images = [...form.images], next = index + offset
    if (next < 0 || next >= images.length) return
    ;[images[index], images[next]] = [images[next], images[index]]
    update({ images }); setSelectedImage(next)
  }

  const locked = Boolean(busy) || loading || uncertain || conflict || Boolean(loadError)
  const livePath = publicPath(document?.publication.publicPath ?? null)
  const suppliedImages = form?.images.map(image => image.trim()).filter(Boolean) ?? []
  const currentImage = suppliedImages.length ? previewImageUrl(suppliedImages[Math.min(selectedImage, suppliedImages.length - 1)]) : previewImageUrl(document?.image.generatedSrc) || previewImageUrl(document?.image.fallbackSrc)
  const brandLabel = document?.brandOptions.find(brand => brand.slug === form?.brand)?.label ?? form?.brand ?? ''
  const dirty = Boolean(document && form && JSON.stringify(form) !== JSON.stringify(toForm(document.draft ?? document.values)))
  const changedFields = document && review?.values ? (Object.keys(FIELD_LABELS) as (keyof ProductEditorValues)[]).filter(key => JSON.stringify(document.values[key]) !== JSON.stringify(review.values?.[key])) : []

  return (
    <div className="mx-auto max-w-[1500px] space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><Link href="/admin/products" className="inline-flex items-center gap-1 text-sm text-primary underline"><ArrowLeft className="size-4" aria-hidden="true" />Product inventory</Link><h1 className="mt-3 text-2xl font-bold">Product page editor</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Edit the product's content, pricing, availability and image gallery. Save a private draft, review its product-page preview, then publish the chosen version.</p></div><div className="flex flex-wrap gap-2"><Link href={`/admin/content-studio?${targetQuery(target)}`} className={button}>Create sourced content</Link><button type="button" className={button} disabled={Boolean(busy) || loading} onClick={() => void loadDocument()}><RefreshCw className="size-4" aria-hidden="true" />Reload saved product</button>{livePath && document?.publication.published ? <Link href={livePath} target="_blank" className={button}><Eye className="size-4" aria-hidden="true" />View storefront<ArrowUpRight className="size-4" aria-hidden="true" /></Link> : null}</div></header>
      <p className="text-xs text-muted-foreground">Reloading replaces local unsaved edits with the latest saved draft or product. Existing source identifiers and SKU remain attached to this record.</p>
      {loading ? <p role="status" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Loading this product record…</p> : null}
      {loadError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{loadError}</p> : null}
      {error ? <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><p>{error}</p>{conflict ? <p>The source or draft changed after it was loaded. Reload and review the current product before saving again.</p> : null}{uncertain && retryPayload ? <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void send(retryPayload)}>Retry the same {retryPayload.intent === 'save_draft' ? 'draft save' : retryPayload.intent} request</button> : null}{uncertain || conflict ? <button type="button" className={`${button} ml-2`} disabled={Boolean(busy)} onClick={() => void loadDocument()}>Reload and review saved product</button> : null}</div> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">{notice}</p> : null}
      {document && form ? <>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"><div className="flex flex-wrap gap-2 text-xs"><span className={`rounded-full px-3 py-1 font-medium ${document.publication.published ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' : 'bg-muted'}`}>{document.publication.published ? 'Currently published on website' : 'Not published on website'}</span>{document.draft ? <span className="rounded-full bg-amber-500/10 px-3 py-1">Saved private draft available</span> : null}{dirty ? <span className="rounded-full border border-primary/40 px-3 py-1 text-primary">Unsaved local changes</span> : null}</div><p className="max-w-xl break-all text-xs text-muted-foreground">{target.kind === 'catalog' ? `Catalog: ${target.brand} / ${target.slug}` : `Inventory listing: ${target.id}`} · {document.publication.source}</p></div>
        {document.warnings.length ? <ul className="list-disc space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 py-3 pr-4 pl-8 text-xs leading-5">{document.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul> : null}
        <section aria-label="Product page preview" className="grid items-start gap-7 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-10">
          <div className="space-y-3 lg:sticky lg:top-24"><ImagePreview key={currentImage ?? 'empty'} src={currentImage} alt={form.title || 'Product preview'} illustrative={!suppliedImages.length} />{suppliedImages.length > 1 ? <div className="flex flex-wrap gap-2" aria-label="Preview product gallery">{suppliedImages.map((url, index) => <button type="button" key={`${index}-${url}`} aria-label={`Preview image ${index + 1}`} aria-pressed={selectedImage === index} className={`relative size-20 overflow-hidden rounded-lg border-2 bg-muted ${selectedImage === index ? 'border-primary' : 'border-border'}`} onClick={() => setSelectedImage(index)}>{previewImageUrl(url) ? <Image src={url} alt={`Product image ${index + 1}`} fill unoptimized className="object-contain" /> : <ImageIcon className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />}</button>)}</div> : null}<p className="text-xs leading-5 text-muted-foreground">This preview follows the storefront's product layout. Changes become customer-visible only after publishing. Images are public URLs; no file upload or external channel publishing is performed here.</p></div>
          <div className="space-y-5"><div><div className="mb-3 flex flex-wrap gap-2"><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{form.category || 'Part category'}</span><span className="rounded-full border border-border px-3 py-1 text-xs">{availabilityLabels[form.availability]}</span></div><h2 className="text-balance text-3xl font-black tracking-tight sm:text-4xl">{form.title || 'Product title'}</h2><p className="mt-3 text-sm text-muted-foreground">{[brandLabel, form.model, form.year].filter(Boolean).join(' · ') || 'Vehicle details not provided'}</p></div><p className="whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">{form.description || 'Add a product description below.'}</p><div className="grid grid-cols-2 gap-3">{[['Condition', form.condition || 'Not specified'], ['Vehicle fitment', [brandLabel, form.model, form.year].filter(Boolean).join(' ') || 'Not specified'], ['Catalog availability', availabilityLabels[form.availability]], ['Quantity', form.quantity || 'Not tracked']].map(([label, value]) => <div key={label} className="rounded-lg border border-border/40 bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold">{value}</p></div>)}</div><div className="rounded-2xl border border-primary/20 bg-primary/5 p-5"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview price</p><p className="mt-2 text-3xl font-bold text-primary">{form.price.trim() && Number.isFinite(Number(form.price)) ? `USD ${Number(form.price).toFixed(2)}` : form.price.trim() ? 'Enter a valid price' : 'Request a quote'}</p><p className="mt-2 text-xs leading-5 text-muted-foreground">{form.price.trim() ? 'Product price before checkout shipping and taxes.' : 'No fixed price is configured. This part remains quote-only.'} Availability is a catalog setting; confirm the physical part before fulfillment.</p></div><p className="text-xs text-muted-foreground">Local Google feed: {form.excludeFromFeed ? 'excluded' : 'included when the product passes feed requirements'}. External platform processing happens separately.</p></div>
        </section>

        <form aria-label="Edit product content and pricing" onSubmit={submit} className="space-y-5" aria-busy={Boolean(busy)}>
          <fieldset disabled={locked} className="space-y-5 disabled:opacity-65"><legend className="sr-only">Product fields</legend>
            <section className="rounded-xl border border-border bg-card p-5"><h2 className="text-lg font-semibold">Product content</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium sm:col-span-2">Product title<input name="title" className={field} value={form.title} minLength={2} maxLength={150} required onChange={event => update({ title: event.target.value })} /></label><label className="block text-sm font-medium sm:col-span-2">Description<textarea name="description" className={field} rows={5} maxLength={8000} value={form.description} onChange={event => update({ description: event.target.value })} /></label><label className="block text-sm font-medium">Brand<select name="brand" className={field} value={form.brand} disabled={target.kind === 'catalog' || Boolean(document.publication.publicPath)} onChange={event => update({ brand: event.target.value })}><option value="">Choose a brand before publishing</option>{document.brandOptions.map(brand => <option key={brand.slug} value={brand.slug}>{brand.label}</option>)}</select><span className="mt-1 block text-xs font-normal text-muted-foreground">{target.kind === 'catalog' || document.publication.publicPath ? 'The existing catalog identity is preserved.' : 'Select the exact brand; the editor will not infer it from the title.'}</span></label><label className="block text-sm font-medium">Part category<input name="category" className={field} maxLength={100} value={form.category} required onChange={event => update({ category: event.target.value })} /></label><label className="block text-sm font-medium">Vehicle model<input name="model" className={field} maxLength={160} value={form.model} onChange={event => update({ model: event.target.value })} /></label><label className="block text-sm font-medium">Vehicle year / range<input name="year" className={field} maxLength={80} value={form.year} onChange={event => update({ year: event.target.value })} /></label><label className="block text-sm font-medium">Condition<input name="condition" className={field} maxLength={80} value={form.condition} required onChange={event => update({ condition: event.target.value })} /></label></div></section>
            <section className="rounded-xl border border-border bg-card p-5"><h2 className="text-lg font-semibold">Pricing & availability</h2><div className="mt-4 grid gap-4 sm:grid-cols-3"><label className="block text-sm font-medium">Price (USD)<input name="price" type="number" className={field} min="0.01" max="1000000" step="0.01" value={form.price} onChange={event => update({ price: event.target.value })} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Leave blank for quote-only sales.</span></label><label className="block text-sm font-medium">Quantity<input name="quantity" type="number" className={field} min="0" max="1000000" step="1" value={form.quantity} onChange={event => update({ quantity: event.target.value })} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Blank means a stock count is not tracked.</span></label><label className="block text-sm font-medium">Catalog availability<select name="availability" className={field} value={form.availability} onChange={event => update({ availability: event.target.value as ProductEditorValues['availability'] })}>{Object.entries(availabilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div><label className="mt-4 flex items-start gap-2 text-sm"><input name="excludeFromFeed" type="checkbox" className="mt-1" checked={form.excludeFromFeed} onChange={event => update({ excludeFromFeed: event.target.checked })} /><span>Exclude this product from the local Google product feed. Website publication is controlled separately.</span></label></section>
            <section className="rounded-xl border border-border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Product image gallery</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Up to eight public HTTPS image URLs or supported paths under /product-images, /images, or /uploads. The first image is the primary product image.</p></div><button type="button" className={button} disabled={form.images.length >= 8} onClick={() => update({ images: [...form.images, ''] })}><Plus className="size-4" aria-hidden="true" />Add image URL</button></div><ol className="mt-4 space-y-3">{form.images.map((image, index) => <li key={index} className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3"><label className="min-w-52 flex-1 text-sm font-medium">{index === 0 ? 'Primary image URL' : `Image ${index + 1} URL`}<input name={`image-${index}`} className={field} type="text" inputMode="url" maxLength={2048} value={image} placeholder="https://… or /images/part.jpg" onChange={event => update({ images: form.images.map((value, item) => item === index ? event.target.value : value) })} /></label><button type="button" className={button} aria-label={`Move image ${index + 1} earlier`} disabled={index === 0} onClick={() => moveImage(index, -1)}><ChevronLeft className="size-4" aria-hidden="true" /></button><button type="button" className={button} aria-label={`Move image ${index + 1} later`} disabled={index === form.images.length - 1} onClick={() => moveImage(index, 1)}><ChevronRight className="size-4" aria-hidden="true" /></button><button type="button" className={`${button} text-destructive`} aria-label={`Remove image ${index + 1}`} onClick={() => { update({ images: form.images.length === 1 ? [''] : form.images.filter((_, item) => item !== index) }); setSelectedImage(0) }}><Trash2 className="size-4" aria-hidden="true" /></button></li>)}</ol></section>
          </fieldset>
          <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur"><div><p className="text-sm font-semibold">{dirty ? 'Local changes are not yet saved' : document.draft ? 'Editing the saved private draft' : 'Editing saved product values'}</p><p className="mt-1 text-xs text-muted-foreground">Saving a draft leaves the storefront unchanged. Publishing applies the exact reviewed version.</p></div><div className="flex flex-wrap gap-2">{document.publication.published ? <button type="button" className={button} disabled={locked} onClick={() => { setReview({ intent: 'unpublish', expectedVersion: document.version }); setReviewConfirmed(false) }}>Unpublish product</button> : null}<button type="submit" name="intent" value="save_draft" className={button} disabled={locked}><Save className="size-4" aria-hidden="true" />{busy === 'save_draft' ? 'Saving draft…' : 'Save private draft'}</button><button type="submit" name="intent" value="publish" className={primary} disabled={locked}><Send className="size-4" aria-hidden="true" />Review & publish</button></div></div>
        </form>
      </> : null}

      <Dialog open={Boolean(review)} onOpenChange={open => { if (!open && !busy) setReview(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" showCloseButton={!busy}>
          <DialogHeader><DialogTitle>{review?.intent === 'unpublish' ? 'Review product unpublishing' : 'Review exact product publication'}</DialogTitle><DialogDescription>{review?.intent === 'unpublish' ? 'This removes the product from website visibility while preserving its source record and saved data.' : 'Publishing updates this product’s storefront data and local feed eligibility. Review the details below before confirming.'}</DialogDescription></DialogHeader>
          <p className="text-sm font-semibold">{review?.values?.title ?? document?.values.title}</p>
          <p className="break-all text-xs text-muted-foreground">{target.kind === 'catalog' ? `${target.brand} / ${target.slug}` : `Listing ${target.id}`}</p>
          {review?.intent === 'publish' && review.values ? <><dl className="grid gap-3 rounded-lg bg-muted/30 p-4 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Price</dt><dd className="mt-1 font-semibold">{displayValue('price', review.values.price)}</dd></div><div><dt className="text-xs text-muted-foreground">Availability / quantity</dt><dd className="mt-1 font-semibold">{availabilityLabels[review.values.availability]} · {review.values.quantity ?? 'Quantity not tracked'}</dd></div><div><dt className="text-xs text-muted-foreground">Brand</dt><dd className="mt-1">{document?.brandOptions.find(brand => brand.slug === review.values?.brand)?.label ?? review.values.brand}</dd></div><div><dt className="text-xs text-muted-foreground">Product images</dt><dd className="mt-1">{review.values.images.length} supplied</dd></div></dl>{changedFields.length ? <div className="overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[500px] text-left text-xs"><caption className="sr-only">Changes compared with current published product values</caption><thead className="bg-muted/30"><tr><th scope="col" className="p-3">Field</th><th scope="col" className="p-3">Current product</th><th scope="col" className="p-3">Reviewed value</th></tr></thead><tbody>{changedFields.map(key => <tr key={key} className="border-t border-border align-top"><th scope="row" className="p-3 font-medium">{FIELD_LABELS[key]}</th><td className="max-w-xs whitespace-pre-wrap break-all p-3">{document && displayValue(key, document.values[key])}</td><td className="max-w-xs whitespace-pre-wrap break-all p-3">{review.values && displayValue(key, review.values[key])}</td></tr>)}</tbody></table></div> : <p className="text-sm text-muted-foreground">The reviewed content matches the saved product values. Publishing will confirm its website visibility.</p>}</> : null}
          <label className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"><input type="checkbox" className="mt-1" checked={reviewConfirmed} disabled={Boolean(busy)} onChange={event => setReviewConfirmed(event.target.checked)} /><span>{review?.intent === 'unpublish' ? 'I confirm that this specific product should be unpublished from the website.' : 'I reviewed these exact product details and confirm they should be published to the website.'}</span></label>
          <p className="text-xs text-muted-foreground">External Google or social accounts are not updated directly by this action.</p>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={Boolean(busy)} onClick={() => setReview(null)}>Back to editor</button><button type="button" className={review?.intent === 'unpublish' ? `${button} border-destructive text-destructive` : primary} disabled={Boolean(busy) || !reviewConfirmed} onClick={() => { if (review && reviewConfirmed) perform(review.intent, review.values, review.expectedVersion) }}>{busy ? 'Waiting for confirmation…' : review?.intent === 'unpublish' ? 'Confirm unpublish this product' : 'Publish this exact product'}</button></div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
