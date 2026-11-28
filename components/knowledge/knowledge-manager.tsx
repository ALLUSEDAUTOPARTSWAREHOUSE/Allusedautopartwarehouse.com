'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ArrowLeft, ChevronLeft, ChevronRight, FileText, Plus, RefreshCw, Save, Send } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  KNOWLEDGE_CATEGORIES, KNOWLEDGE_CATEGORY_LABELS, KNOWLEDGE_ROLES, knowledgeMutationSchema, knowledgeValuesSchema,
  type KnowledgeAdminSearchResult, type KnowledgeDocument, type KnowledgeMutationResult, type KnowledgeValues,
} from '@/lib/knowledge-policy'
import { isKnowledgeArticle, isKnowledgeDocument, portalButton, portalDate, portalInput, portalRequest, PortalRequestError, roleLabels, versionIsValid } from './portal-helpers'

type Brands = Array<{ slug: string; label: string }>
type Mutation = {
  intent: 'create_draft' | 'save_draft' | 'publish' | 'unpublish'; requestId: string;
  articleId?: string; expectedVersion?: string; values?: KnowledgeValues;
}
type Review = { intent: 'publish' | 'unpublish'; articleId: string; expectedVersion: string; values: KnowledgeValues }
const empty: KnowledgeValues = { title: '', category: 'general', partType: 'general', brand: null, summary: '', content: '', audience: [...KNOWLEDGE_ROLES], sourceLabel: '' }

async function readManagedIndex(url: string): Promise<KnowledgeAdminSearchResult> {
  const result = await portalRequest(url) as KnowledgeAdminSearchResult
  const page = Number(new URL(url, 'https://auapw.invalid').searchParams.get('page') || 1)
  if (!result || !Array.isArray(result.articles) || result.articles.length > 20 || result.page !== page || result.pageSize !== 20
    || typeof result.checkedAt !== 'string' || typeof result.hasMore !== 'boolean' || typeof result.storageReady !== 'boolean'
    || !result.articles.every(item => item && typeof item.id === 'string' && versionIsValid(item.version) && typeof item.title === 'string'
      && Object.hasOwn(KNOWLEDGE_CATEGORY_LABELS, item.category) && ['draft', 'published', 'unpublished'].includes(item.status)
      && typeof item.hasDraft === 'boolean' && typeof item.updatedAt === 'string' && typeof item.sourceLabel === 'string')) {
    throw new Error('Managed knowledge records could not be verified. No empty library or publication status is inferred.')
  }
  return result
}

export function KnowledgeManager({ brands, articleId = null, copyId = null, createNew = false }: { brands: Brands; articleId?: string | null; copyId?: string | null; createNew?: boolean }) {
  if (articleId || copyId || createNew) return <KnowledgeEditor key={articleId || copyId || 'new'} brands={brands} articleId={articleId} copyId={copyId} />
  return <KnowledgeManagedIndex />
}

function KnowledgeManagedIndex() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/admin/knowledge?${new URLSearchParams({ q: search, page: String(page) })}`, readManagedIndex, { shouldRetryOnError: false, keepPreviousData: false })
  const current = error ? null : data
  function submit(event: FormEvent) { event.preventDefault(); setSearch(query.trim()); setPage(1) }
  return <section aria-label="Managed knowledge articles" className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">Administrator articles</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Create and review guidance, policies, FAQ answers and sales responses. Private drafts are separate from the published content available to staff and AI retrieval.</p></div>{current?.storageReady ? <Link href="/admin/knowledge?new=1" className={`${portalButton} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}><Plus className="size-4" aria-hidden="true" />Create article</Link> : <button type="button" disabled className={portalButton}><Plus className="size-4" aria-hidden="true" />Create article</button>}</div>
    <form onSubmit={submit} aria-label="Search managed knowledge" className="flex flex-wrap items-end gap-3"><label className="min-w-56 flex-1 space-y-1.5 text-xs font-medium">Search title or summary<input name="managedSearch" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} className={portalInput} placeholder="Search saved administrator articles" /></label><button type="submit" className={portalButton}>Search drafts & articles</button><button type="button" disabled={isValidating} onClick={() => void mutate().catch(() => undefined)} className={portalButton}><RefreshCw className="size-4" aria-hidden="true" />Refresh</button></form>
    {error ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">{error instanceof Error ? error.message : 'Managed knowledge is unavailable.'}</p> : isLoading || !current ? <p role="status" className="p-5 text-sm text-muted-foreground">Checking managed knowledge storage…</p> : !current.storageReady ? <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-5 text-sm">Managed knowledge storage is not ready. Creation, editing and publication are unavailable until the reviewed knowledge migration is applied. This is not a confirmed empty library. Built-in guidance remains in Published library.</p> : <>
      <p className="text-xs text-muted-foreground">{current.articles.length} records on page {current.page} · Checked {portalDate(current.checkedAt)}</p>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[950px] text-sm"><thead className="bg-muted/40 text-left text-xs text-muted-foreground"><tr>{['Article', 'Category', 'Part type', 'Brand', 'Publication', 'Private draft', 'Updated', 'Published at', 'Source / review reference'].map(label => <th key={label} scope="col" className="border-b border-border px-4 py-3">{label}</th>)}</tr></thead><tbody>{current.articles.map(item => {
        const editHref = `/admin/knowledge?edit=${encodeURIComponent(item.id)}`, historyHref = `/admin/knowledge?history=${encodeURIComponent(item.id)}`
        const cells = [
          { label: 'Article', value: <><strong>{item.title}</strong><span className="mt-1 block text-xs text-muted-foreground">{item.summary}</span></>, href: editHref },
          { label: 'Category', value: KNOWLEDGE_CATEGORY_LABELS[item.category], href: editHref },
          { label: 'Part type', value: item.partType, href: editHref }, { label: 'Brand', value: item.brand || 'All brands', href: editHref },
          { label: 'Publication', value: item.status, href: editHref }, { label: 'Private draft', value: item.hasDraft ? 'Saved draft' : 'No private changes', href: editHref },
          { label: 'Updated', value: portalDate(item.updatedAt), href: historyHref }, { label: 'Published at', value: portalDate(item.publishedAt), href: historyHref },
          { label: 'Source / review reference', value: item.sourceLabel, href: editHref },
        ]
        return <tr key={item.id} className="border-b border-border last:border-0">{cells.map(cell => <td key={cell.label} className="max-w-sm p-0 align-top"><Link href={cell.href} aria-label={`Open ${cell.label.toLowerCase()} for ${item.title}`} className="block min-h-12 px-4 py-4 text-left hover:bg-muted hover:underline focus-visible:outline-2 focus-visible:outline-primary">{cell.value}</Link></td>)}</tr>
      })}</tbody></table>{!current.articles.length ? <p className="p-6 text-sm text-muted-foreground">No managed articles matched this search. Create a private article or copy built-in guidance into a draft.</p> : null}</div>
      <nav aria-label="Managed article pages" className="flex items-center justify-between gap-3"><button type="button" disabled={page <= 1 || isValidating} onClick={() => setPage(value => Math.max(1, value - 1))} className={portalButton}><ChevronLeft className="size-4" aria-hidden="true" />Previous</button><span className="text-xs text-muted-foreground">Page {page}</span><button type="button" disabled={!current.hasMore || page >= 1000 || isValidating} onClick={() => setPage(value => Math.min(1000, value + 1))} className={portalButton}>Next<ChevronRight className="size-4" aria-hidden="true" /></button></nav>
    </>}
  </section>
}

export function KnowledgeEditor({ brands, articleId, copyId }: { brands: Brands; articleId: string | null; copyId: string | null }) {
  const [document, setDocument] = useState<KnowledgeDocument | null>(null)
  const [form, setForm] = useState<KnowledgeValues>({ ...empty, audience: [...empty.audience] })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState<Mutation | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const writing = useRef(false)
  const savedId = useRef(articleId)
  const pendingRequest = useRef<Mutation | null>(null)

  const load = useCallback(async () => {
    if (writing.current || pendingRequest.current) return
    setLoading(true); setLoadError('')
    try {
      const readiness = await readManagedIndex('/api/admin/knowledge?page=1')
      if (!readiness.storageReady) throw new Error('Managed knowledge storage is not ready. Editing and publication are disabled until the reviewed knowledge migration is applied.')
      if (savedId.current) {
        const value = await portalRequest(`/api/admin/knowledge?id=${encodeURIComponent(savedId.current)}`) as { document?: unknown }
        if (!value || !isKnowledgeDocument(value.document) || value.document.id !== savedId.current) throw new Error('The exact saved article and version could not be verified.')
        setDocument(value.document); setForm(value.document.draft || value.document.values)
      } else if (copyId) {
        const result = await portalRequest(`/api/knowledge?id=${encodeURIComponent(copyId)}`) as { article?: unknown }
        if (!result || !isKnowledgeArticle(result.article) || result.article.id !== copyId) throw new Error('The source article could not be verified for a private copy.')
        const { title, category, partType, brand, summary, content, audience, sourceLabel } = result.article
        setForm({ title, category, partType, brand, summary, content, audience: [...audience], sourceLabel })
      }
      setPending(null); setConflict(false); setActionError(''); setReview(null); setConfirmed(false)
    } catch (failure) { setLoadError(failure instanceof Error ? failure.message : 'The knowledge editor is unavailable.') }
    finally { setLoading(false) }
  }, [copyId])
  useEffect(() => { void load() }, [load])

  function values() {
    const result = knowledgeValuesSchema.safeParse(form)
    if (!result.success) { setActionError(result.error.issues.map(issue => `${issue.path.join('.') || 'Article'}: ${issue.message}`).join(' ')); return null }
    return result.data
  }
  function showReview(intent: 'publish' | 'unpublish') {
    if (!document || writing.current || loading || loadError || pending || conflict) return
    const content = intent === 'unpublish' ? document.values : values()
    if (!content) return
    setActionError(''); setConfirmed(false)
    setReview({ intent, articleId: document.id, expectedVersion: document.version, values: { ...content, audience: [...content.audience] } })
  }
  async function save(action: Mutation) {
    if (writing.current || loading || loadError || conflict) return
    const parsed = knowledgeMutationSchema.safeParse(action)
    if (!parsed.success) { setActionError(parsed.error.issues[0]?.message || 'Review the exact article request.'); return }
    const wasUnconfirmed = Boolean(pendingRequest.current)
    writing.current = true; setBusy(true); setActionError(''); setNotice('')
    pendingRequest.current = action
    setPending(action); setReview(null); setConfirmed(false)
    try {
      const result = await portalRequest('/api/admin/knowledge', action) as KnowledgeMutationResult
      if (!result || !isKnowledgeDocument(result.document) || typeof result.message !== 'string' || (action.articleId && result.document.id !== action.articleId)) throw new Error('The save acknowledgment did not confirm the exact article.')
      savedId.current = result.document.id
      setDocument(result.document); setForm(result.document.draft || result.document.values)
      pendingRequest.current = null; setPending(null); setNotice(result.message)
    } catch (failure) {
      if (failure instanceof PortalRequestError && failure.status === 409) {
        pendingRequest.current = null; setPending(null); setConflict(true); setActionError(`${failure.message} Reload and review the saved version before another change.`)
      } else if (!wasUnconfirmed && failure instanceof PortalRequestError && failure.status >= 400 && failure.status < 500) {
        pendingRequest.current = null; setPending(null); setActionError(failure.message)
      } else {
        setActionError('The save result is unconfirmed. The server may have saved it. Retry the same request to reuse its exact content, article version and request ID.')
      }
    } finally { writing.current = false; setBusy(false) }
  }
  function saveDraft(event: FormEvent) {
    event.preventDefault()
    if (pending || busy || conflict || loading || loadError) return
    const content = values()
    if (!content) return
    void save({ intent: document ? 'save_draft' : 'create_draft', requestId: crypto.randomUUID(), ...(document ? { articleId: document.id, expectedVersion: document.version } : {}), values: content })
  }
  function publishReviewed() {
    if (!review || !confirmed || busy) return
    void save({ intent: review.intent, requestId: crypto.randomUUID(), articleId: review.articleId, expectedVersion: review.expectedVersion, ...(review.intent === 'publish' ? { values: review.values } : {}) })
  }
  const disabled = loading || Boolean(loadError) || busy || Boolean(pending) || conflict

  return <section className="space-y-5" aria-label="Knowledge article editor">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><Link href="/admin/knowledge?manage=1" className="inline-flex items-center gap-2 text-sm text-primary underline"><ArrowLeft className="size-4" aria-hidden="true" />Managed articles</Link><h2 className="mt-3 text-2xl font-bold">{document ? 'Review article & private draft' : copyId ? 'Copy guidance into a private draft' : 'Create a knowledge article'}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Save the draft first, then review the exact content and department audience before publication. Publishing makes this version available to matching staff searches and their AI assistants.</p></div><button type="button" className={portalButton} disabled={loading || busy || Boolean(pending)} onClick={() => void load()}><RefreshCw className="size-4" aria-hidden="true" />Reload saved article</button></div>
    {document ? <p className="rounded-lg border border-border bg-muted/30 p-3 text-sm"><span className="font-semibold capitalize">{document.status}</span>{document.draft ? ' · Private draft saved' : ' · No separate private draft'} · Updated {portalDate(document.updatedAt)}<span className="mt-1 block break-all font-mono text-[11px] text-muted-foreground">{document.id}</span></p> : null}
    {loading ? <p role="status" className="text-sm text-muted-foreground">Checking saved knowledge and editing access…</p> : null}
    {loadError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{loadError}</p> : null}
    {notice ? <p role="status" className="rounded-lg bg-muted p-4 text-sm">{notice}</p> : null}
    {actionError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{actionError}</p> : null}
    {pending && !busy ? <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4"><p className="text-sm">Editing is paused while this exact request is unconfirmed.</p><button type="button" onClick={() => void save(pending)} className={`${portalButton} mt-3`}>Retry same knowledge request</button></div> : null}
    {conflict ? <div className="rounded-lg border border-amber-500/30 p-4 text-sm"><p>The saved article changed. Reloading replaces local edits with the latest saved version.</p><button type="button" onClick={() => void load()} disabled={busy} className={`${portalButton} mt-3`}>Reload & review current article</button></div> : null}
    <form onSubmit={saveDraft} aria-label="Save knowledge draft" className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <fieldset disabled={disabled} className="space-y-5 disabled:opacity-60">
        <div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1.5 text-sm font-medium sm:col-span-2">Article title<input name="title" className={portalInput} minLength={2} maxLength={160} required value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label><label className="space-y-1.5 text-sm font-medium">Category<select name="category" className={portalInput} value={form.category} onChange={event => setForm({ ...form, category: event.target.value as KnowledgeValues['category'] })}>{KNOWLEDGE_CATEGORIES.map(category => <option key={category} value={category}>{KNOWLEDGE_CATEGORY_LABELS[category]}</option>)}</select></label><label className="space-y-1.5 text-sm font-medium">Part type<select name="partType" className={portalInput} value={form.partType} onChange={event => setForm({ ...form, partType: event.target.value as KnowledgeValues['partType'] })}><option value="general">General guidance</option><option value="engine">Engine</option><option value="transmission">Transmission</option></select></label><label className="space-y-1.5 text-sm font-medium">Brand scope<select name="brand" className={portalInput} value={form.brand || ''} onChange={event => setForm({ ...form, brand: event.target.value || null })}><option value="">All brands</option>{brands.map(brand => <option key={brand.slug} value={brand.slug}>{brand.label}</option>)}</select></label><label className="space-y-1.5 text-sm font-medium">Source / review reference<input name="sourceLabel" className={portalInput} minLength={2} maxLength={160} required value={form.sourceLabel} placeholder="Written policy, document revision or reviewer reference" onChange={event => setForm({ ...form, sourceLabel: event.target.value })} /></label><label className="space-y-1.5 text-sm font-medium sm:col-span-2">Search summary<textarea name="summary" rows={2} maxLength={500} className={portalInput} value={form.summary} onChange={event => setForm({ ...form, summary: event.target.value })} /></label></div>
        <fieldset className="rounded-lg border border-border p-4"><legend className="px-1 text-sm font-semibold">Department audience</legend><p className="mb-3 text-xs text-muted-foreground">Choose who can retrieve the published article. Administrators can manage every article.</p><div className="flex flex-wrap gap-4">{KNOWLEDGE_ROLES.map(role => <label key={role} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`audience-${role}`} checked={form.audience.includes(role)} onChange={event => setForm({ ...form, audience: event.target.checked ? [...form.audience.filter(item => item !== role), role] : form.audience.filter(item => item !== role) })} />{roleLabels[role]}</label>)}</div></fieldset>
        <label className="block space-y-2 text-sm font-medium">Guidance content<textarea name="content" rows={16} maxLength={24000} required value={form.content} onChange={event => setForm({ ...form, content: event.target.value })} className={`${portalInput} leading-6`} /><span className="block text-xs font-normal text-muted-foreground">{form.content.length.toLocaleString()}/24,000 characters. Record source-backed guidance and unknowns. Product prices, stock, compatibility and order outcomes must come from their exact current records.</span></label>
        <div className="flex flex-wrap items-center gap-3"><button type="submit" className={portalButton}><Save className="size-4" aria-hidden="true" />{busy ? 'Saving…' : 'Save private draft'}</button><button type="button" disabled={!document} onClick={() => showReview('publish')} className={`${portalButton} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}><Send className="size-4" aria-hidden="true" />Review publication</button>{document?.status === 'published' ? <button type="button" onClick={() => showReview('unpublish')} className={portalButton}>Unpublish article</button> : null}{!document ? <p className="text-xs text-muted-foreground">Save a private draft before reviewing publication.</p> : null}</div>
      </fieldset>
    </form>
    {document ? <Link href={`/admin/knowledge?history=${encodeURIComponent(document.id)}`} className={portalButton}>Open every saved revision</Link> : null}
    {document?.status === 'published' ? <Link href={`/admin/knowledge?articleId=${encodeURIComponent(document.id)}`} className="inline-flex items-center gap-2 text-sm text-primary underline"><FileText className="size-4" aria-hidden="true" />Open published article in this portal</Link> : null}
    <p className="text-xs text-muted-foreground">Reload saved article replaces unsaved local changes. Built-in starter guidance is immutable; copies are managed as separate articles.</p>
    <Dialog open={Boolean(review)} onOpenChange={open => { if (!open && !busy) { setReview(null); setConfirmed(false) } }}><DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{review?.intent === 'unpublish' ? 'Review article unpublication' : 'Review exact article publication'}</DialogTitle><DialogDescription>{review?.intent === 'unpublish' ? 'This article will stop appearing in staff search and AI retrieval. Its saved content is retained.' : 'This exact reviewed content will replace the published version for the selected departments.'}</DialogDescription></DialogHeader>{review ? <div className="space-y-4"><dl className="grid gap-3 rounded-lg bg-muted/40 p-4 text-sm sm:grid-cols-2">{[['Article', review.values.title], ['Category', KNOWLEDGE_CATEGORY_LABELS[review.values.category]], ['Part type', review.values.partType], ['Brand', review.values.brand || 'All brands'], ['Audience', review.values.audience.map(role => roleLabels[role]).join(', ')], ['Source / review reference', review.values.sourceLabel]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>)}</dl>{review.values.summary ? <p className="text-sm leading-6 text-muted-foreground">{review.values.summary}</p> : null}<div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border p-4 text-sm leading-7">{review.values.content}</div><p className="break-all font-mono text-[11px] text-muted-foreground">Article {review.articleId} · Version {review.expectedVersion}</p><label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1" /><span>{review.intent === 'unpublish' ? 'I confirm removal of this exact article from published staff guidance.' : 'I reviewed this exact content, source reference and department audience for publication.'}</span></label><button type="button" disabled={!confirmed || busy} onClick={publishReviewed} className={`${portalButton} w-full border-primary bg-primary text-primary-foreground hover:bg-primary/90`}>{review.intent === 'unpublish' ? 'Confirm unpublish article' : 'Publish this exact article'}</button></div> : null}</DialogContent></Dialog>
  </section>
}
