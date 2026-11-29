'use client'

import { useState, type FormEvent, type KeyboardEvent } from 'react'
import Link from 'next/link'
import useSWR from 'swr'

export interface ChatPartHit {
  name: string
  year: string
  model: string
  brandLabel: string
  category: string
  price: number | null
  url: string
  warranty: string
  shipping: string
  availability: string
  compatibility: string
}

interface PartsData {
  hits: ChatPartHit[]
  popular: ChatPartHit[]
  brands: { label: string; slug: string; count: number; url: string }[]
  source: 'published_catalog'
  checkedAt: string
}

function isPartHit(value: unknown): value is ChatPartHit {
  if (!value || typeof value !== 'object') return false
  const part = value as Record<string, unknown>
  return ['name', 'year', 'model', 'brandLabel', 'category', 'url', 'warranty', 'shipping', 'availability', 'compatibility'].every(key => typeof part[key] === 'string') &&
    (part.price === null || (typeof part.price === 'number' && Number.isFinite(part.price) && part.price >= 0))
}

async function fetcher(url: string): Promise<PartsData> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('Current catalog unavailable.')
  const data = await response.json() as Partial<PartsData> | null
  if (!data || data.source !== 'published_catalog' || typeof data.checkedAt !== 'string' || !Number.isFinite(Date.parse(data.checkedAt)) ||
    !Array.isArray(data.hits) || !data.hits.every(isPartHit) || !Array.isArray(data.popular) || !data.popular.every(isPartHit) ||
    !Array.isArray(data.brands) || !data.brands.every(brand => brand && typeof brand.label === 'string' && typeof brand.slug === 'string' && typeof brand.url === 'string' && Number.isSafeInteger(brand.count) && brand.count >= 0)) {
    throw new Error('Current catalog unavailable.')
  }
  return data as PartsData
}

function priceLabel(price: number | null) {
  return typeof price === 'number' ? `$${price.toLocaleString('en-US')}` : 'Call for price'
}

export function ChatPartsPanel({
  onQuote,
}: {
  onQuote: (part: 'Engine' | 'Transmission' | '') => void
}) {
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')

  const params = new URLSearchParams()
  if (query) params.set('q', query)
  if (category) params.set('category', category)
  const { data, error, isLoading, isValidating, mutate } = useSWR<PartsData>(`/api/chat/parts?${params.toString()}`, fetcher, {
    keepPreviousData: false,
    shouldRetryOnError: false,
  })

  // SWR retains its last successful data after a failed revalidation. Do not
  // display those cards or counts as current when publication cannot be checked.
  const visibleData = !error && !isLoading ? data : undefined
  const results = query ? visibleData?.hits ?? [] : visibleData?.popular ?? []

  function submit(e?: FormEvent) {
    e?.preventDefault()
    setQuery(draft.trim())
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    submit()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor="chat-parts-search">
          Search used engines and transmissions
        </label>
        <input
          id="chat-parts-search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="e.g. 2018 Ford F-150 engine"
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm"
        />
        <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
          Search
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: '', label: 'All parts' },
          { id: 'engine', label: 'Engines' },
          { id: 'transmission', label: 'Transmissions' },
        ].map((opt) => (
          <button
            key={opt.id || 'all'}
            type="button"
            onClick={() => setCategory(opt.id)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              category === opt.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-muted text-foreground'
            }`}
          >
            {opt.label}
          </button>
        ))}
        <Link href="/brands" className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-primary">
          All brands
        </Link>
        <Link href="/used-engines" className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-primary">
          Used engines
        </Link>
        <Link href="/used-transmissions" className="rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-primary">
          Used transmissions
        </Link>
      </div>

      {isLoading && !error ? <p role="status" className="text-xs text-muted-foreground">Loading parts…</p> : null}

      {error ? <div role="alert" className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
        <p>Current parts availability could not be verified. Please try again or ask for a quote.</p>
        <button type="button" disabled={isValidating} className="mr-3 underline disabled:opacity-50" onClick={() => { void mutate().catch(() => undefined) }}>{isValidating ? 'Checking…' : 'Try again'}</button>
        <button type="button" className="underline" onClick={() => onQuote('')}>Request a quote</button>
      </div> : null}

      {visibleData && results.length === 0 ? (
        <div className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {query ? 'No exact matches. Include a make (Ford, Chevy, Toyota…) or' : 'No published parts match these filters. You can'}
          {' '}
          <button type="button" className="underline" onClick={() => onQuote('')}>
            fill the quote form
          </button>
          {' '}and a specialist will look it up.
        </div>
      ) : null}

      {results.length > 0 ? <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{query ? 'Search results' : 'Current published parts'}</h3> : null}

      <ul className="flex flex-col gap-2">
        {results.map((hit) => (
          <li key={hit.url} className="rounded-lg border border-border bg-card p-3">
            <p className="text-sm font-semibold leading-snug text-foreground">{hit.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[hit.year, hit.brandLabel, hit.model].filter(Boolean).join(' ')}
              {hit.compatibility ? ` · ${hit.compatibility}` : ''}
            </p>
            <p className="mt-1 text-sm font-bold text-foreground">{priceLabel(hit.price)}</p>
            <p className="text-[11px] text-muted-foreground">
              {hit.availability}
              {hit.warranty ? ` · ${hit.warranty}` : ''}
              {hit.shipping ? ` · ${hit.shipping}` : ''}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link href={hit.url} className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                View details
              </Link>
              <button
                type="button"
                onClick={() => onQuote(/trans/i.test(hit.category) ? 'Transmission' : /engine|motor/i.test(hit.category) ? 'Engine' : '')}
                className="rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold"
              >
                Get a quote
              </button>
            </div>
          </li>
        ))}
      </ul>

      {!query && visibleData?.brands?.length ? (
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Shop by brand</p>
          <div className="flex flex-wrap gap-1.5">
            {visibleData.brands.map((brand) => (
              <Link
                key={brand.slug}
                href={brand.url}
                className="rounded-md border border-border bg-muted px-2 py-1 text-[11px] font-semibold text-foreground"
              >
                {brand.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
