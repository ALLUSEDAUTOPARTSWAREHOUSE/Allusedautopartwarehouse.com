'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { BookOpen, ChevronLeft, ChevronRight, FileText, PencilLine, RefreshCw, Search } from 'lucide-react'
import { KNOWLEDGE_CATEGORIES, KNOWLEDGE_CATEGORY_LABELS, type KnowledgeArticle, type KnowledgeCollection, type KnowledgeSearchResult } from '@/lib/knowledge-policy'
import { isKnowledgeArticle, portalButton, portalDate, portalInput, portalRequest, roleLabels } from './portal-helpers'

type Filter = { q: string; brand: string; partType: string; category: string }
type Props = { mode: 'admin' | 'staff'; articleId?: string | null; brands: Array<{ slug: string; label: string }>; initialBrand?: string; collection?: KnowledgeCollection }

async function readLibrary(url: string): Promise<KnowledgeSearchResult> {
  const value = await portalRequest(url) as KnowledgeSearchResult
  const page = Number(new URL(url, 'https://auapw.invalid').searchParams.get('page'))
  if (!value || !Array.isArray(value.articles) || !value.articles.every(isKnowledgeArticle) || value.articles.length > 20
    || value.page !== page || value.pageSize !== 20 || typeof value.hasMore !== 'boolean' || typeof value.storageReady !== 'boolean'
    || !['published_for_role', 'published_all'].includes(value.scope) || typeof value.checkedAt !== 'string') {
    throw new Error('The published knowledge index could not be verified. Refresh before relying on these results.')
  }
  return value
}
async function readArticle(url: string): Promise<KnowledgeArticle> {
  const value = await portalRequest(url) as { article?: unknown }
  const id = new URL(url, 'https://auapw.invalid').searchParams.get('id')
  if (!value || !isKnowledgeArticle(value.article) || value.article.id !== id) throw new Error('This exact published article could not be verified.')
  return value.article
}

export function KnowledgeLibrary({ mode, articleId = null, brands, initialBrand = '', collection = 'all' }: Props) {
  const [draft, setDraft] = useState<Filter>({ q: '', brand: initialBrand, partType: '', category: '' })
  const [filter, setFilter] = useState<Filter>({ q: '', brand: initialBrand, partType: '', category: '' })
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ page: String(page) })
  if (collection !== 'all') params.set('collection', collection)
  for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value)
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/knowledge?${params}`, readLibrary, { shouldRetryOnError: false, keepPreviousData: false })
  const current = error ? null : data
  const base = mode === 'admin' ? '/admin/knowledge' : '/staff/knowledge'
  const articleHref = (id: string) => `${base}?${new URLSearchParams({ articleId: id, ...(collection !== 'all' ? { collection } : {}), ...(initialBrand ? { brand: initialBrand } : {}) })}`
  function search(event: FormEvent) { event.preventDefault(); setFilter({ ...draft, q: draft.q.trim() }); setPage(1) }

  return <section className="space-y-5" aria-label="Published parts knowledge">
    <form onSubmit={search} aria-label="Search parts knowledge" className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1.3fr_auto]">
      <label className="space-y-1.5 text-xs font-medium">Search guidance<input name="q" value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} maxLength={120} placeholder="Fitment, price objection, shipping, mechanic…" className={portalInput} /></label>
      <label className="space-y-1.5 text-xs font-medium">Brand<select name="brand" value={draft.brand} onChange={event => setDraft({ ...draft, brand: event.target.value })} className={portalInput}><option value="">All brands</option>{brands.map(brand => <option key={brand.slug} value={brand.slug}>{brand.label}</option>)}</select></label>
      <label className="space-y-1.5 text-xs font-medium">Part type<select name="partType" value={draft.partType} onChange={event => setDraft({ ...draft, partType: event.target.value })} className={portalInput}><option value="">All parts</option><option value="engine">Engines</option><option value="transmission">Transmissions</option><option value="general">General guidance</option></select></label>
      <label className="space-y-1.5 text-xs font-medium">Category<select name="category" value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })} className={portalInput}><option value="">All categories</option>{KNOWLEDGE_CATEGORIES.map(category => <option key={category} value={category}>{KNOWLEDGE_CATEGORY_LABELS[category]}</option>)}</select></label>
      <button type="submit" className={`${portalButton} self-end border-primary bg-primary text-primary-foreground hover:bg-primary/90`}><Search className="size-4" aria-hidden="true" />Search</button>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"><p>{current ? `Page ${current.page} · ${current.articles.length} published articles returned · Checked ${portalDate(current.checkedAt)}` : 'Published guidance and current source labels.'}</p><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={portalButton}><RefreshCw className="size-4" aria-hidden="true" />Refresh guidance</button></div>
    {current && !current.storageReady ? <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">Managed knowledge storage is not ready. The available built-in guidance is shown; saved administrator articles have not been confirmed.</p> : null}
    <div className={`grid gap-5 ${articleId ? 'lg:grid-cols-[minmax(18rem,24rem)_1fr]' : ''}`}>
      <div className="min-w-0 space-y-4">
        {error ? <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'The knowledge index is unavailable.'}</p> : isLoading || !current ? <p role="status" className="p-5 text-sm text-muted-foreground">Loading published guidance…</p> : <>
          <div className={`grid gap-3 ${articleId ? '' : 'md:grid-cols-2 xl:grid-cols-3'}`}>
            {current.articles.map(article => <article key={article.id} className={`rounded-xl border bg-card p-5 ${articleId === article.id ? 'border-primary' : 'border-border'}`}>
              <div className="flex flex-wrap gap-2 text-[11px] font-medium"><span className="rounded-full bg-primary/10 px-2 py-1 text-primary">{KNOWLEDGE_CATEGORY_LABELS[article.category]}</span><span className="rounded-full bg-muted px-2 py-1 text-muted-foreground">{article.origin === 'builtin' ? 'Starter guidance' : 'Published by administrator'}</span></div>
              <h2 className="mt-3 text-base font-semibold leading-6"><Link href={articleHref(article.id)} className="hover:text-primary hover:underline">{article.title}</Link></h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{article.summary || 'Open this article to review its guidance and source.'}</p>
              <p className="mt-3 text-xs text-muted-foreground">{article.brand ? brands.find(brand => brand.slug === article.brand)?.label || article.brand : 'General brand guidance'} · {article.partType === 'general' ? 'All part types' : article.partType === 'engine' ? 'Engine' : 'Transmission'}</p>
              <Link href={articleHref(article.id)} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary"><BookOpen className="size-4" aria-hidden="true" />Read in portal</Link>
            </article>)}
          </div>
          {!current.articles.length ? <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">No published articles matched these filters. Clear a filter or ask an administrator to review the missing guidance.</p> : null}
          <nav aria-label="Knowledge result pages" className="flex items-center justify-between gap-3"><button type="button" disabled={page <= 1 || isValidating} onClick={() => setPage(value => Math.max(1, value - 1))} className={portalButton}><ChevronLeft className="size-4" aria-hidden="true" />Previous</button><span className="text-xs text-muted-foreground">Page {page}</span><button type="button" disabled={!current.hasMore || page >= 1000 || isValidating} onClick={() => setPage(value => Math.min(1000, value + 1))} className={portalButton}>Next<ChevronRight className="size-4" aria-hidden="true" /></button></nav>
        </>}
      </div>
      {articleId ? <KnowledgeArticleView key={articleId} id={articleId} mode={mode} brands={brands} /> : null}
    </div>
  </section>
}

export function KnowledgeArticleView({ id, mode, brands }: { id: string; mode: 'admin' | 'staff'; brands: Array<{ slug: string; label: string }> }) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/knowledge?id=${encodeURIComponent(id)}`, readArticle, { shouldRetryOnError: false })
  if (error) return <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5" role="alert"><p className="text-sm text-destructive">{error instanceof Error ? error.message : 'This article is unavailable for your current account.'}</p><button type="button" className={`${portalButton} mt-4`} disabled={isValidating} onClick={() => void mutate().catch(() => undefined)}>Refresh article</button></div>
  if (isLoading || !data) return <p className="rounded-xl border border-border p-6 text-sm text-muted-foreground" role="status">Loading the exact published article…</p>
  const brandLabel = data.brand ? brands.find(brand => brand.slug === data.brand)?.label || data.brand : 'All brands'
  return <article aria-labelledby="knowledge-article-title" className="min-w-0 self-start rounded-xl border border-border bg-card p-5 sm:p-7">
    <div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-green-600/10 px-2.5 py-1 font-semibold text-green-800 dark:text-green-300">Published guidance</span><span className="text-muted-foreground">{KNOWLEDGE_CATEGORY_LABELS[data.category]} · {brandLabel}</span></div>
    <h2 id="knowledge-article-title" className="mt-4 text-2xl font-bold leading-tight">{data.title}</h2>
    {data.summary ? <p className="mt-3 text-base leading-7 text-muted-foreground">{data.summary}</p> : null}
    <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs leading-5 text-muted-foreground"><FileText className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span><strong className="font-medium text-foreground">Source:</strong> {data.sourceLabel}</span></p>
    <div className="mt-6 whitespace-pre-wrap break-words text-sm leading-7">{data.content}</div>
    <dl className="mt-6 space-y-2 border-t border-border pt-4 text-xs text-muted-foreground"><div><dt className="inline font-medium text-foreground">Visible to: </dt><dd className="inline">{data.audience.map(role => roleLabels[role]).join(', ')}</dd></div><div><dt className="inline font-medium text-foreground">Publication: </dt><dd className="inline">{data.origin === 'builtin' ? 'Built-in operational guidance' : portalDate(data.publishedAt)}</dd></div><div><dt className="inline font-medium text-foreground">Article reference: </dt><dd className="inline break-all font-mono">{data.id}</dd></div><div><dt className="inline font-medium text-foreground">Version: </dt><dd className="inline break-all font-mono">{data.version}</dd></div></dl>
    <div className="mt-5 flex flex-wrap gap-2"><a href="#knowledge-ai" className={portalButton}>Discuss with the AUAPW assistant</a>{mode === 'admin' ? <Link href={data.origin === 'managed' ? `/admin/knowledge?edit=${encodeURIComponent(data.id)}` : `/admin/knowledge?copy=${encodeURIComponent(data.id)}`} className={portalButton}><PencilLine className="size-4" aria-hidden="true" />{data.origin === 'managed' ? 'Edit private draft' : 'Copy to a private draft'}</Link> : null}</div>
  </article>
}
