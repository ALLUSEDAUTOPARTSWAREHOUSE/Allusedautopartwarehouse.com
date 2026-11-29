'use client'

import { useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ChevronLeft, ChevronRight, History, RefreshCw } from 'lucide-react'
import type { KnowledgeHistoryResult, KnowledgeRevision } from '@/lib/knowledge-policy'
import { isKnowledgeDocument, portalButton, portalDate, portalRequest, roleLabels, versionIsValid } from './portal-helpers'

const labels = { create_draft: 'Created private draft', save_draft: 'Saved private draft', publish: 'Published exact content', unpublish: 'Removed from publication' }
export async function readKnowledgeHistory(url: string): Promise<KnowledgeHistoryResult> {
  const result = await portalRequest(url) as KnowledgeHistoryResult
  const query = new URL(url, 'https://auapw.invalid').searchParams
  if (!result || result.articleId !== (query.get('id') || null) || result.page !== Number(query.get('page'))
    || result.pageSize !== 20 || typeof result.hasMore !== 'boolean' || typeof result.checkedAt !== 'string'
    || !Array.isArray(result.events) || result.events.length > 20 || !result.events.every(event => event && typeof event.id === 'string'
      && event.articleId === event.document?.id && (!result.articleId || event.articleId === result.articleId)
      && isKnowledgeDocument(event.document) && event.nextVersion === event.document.version && versionIsValid(event.nextVersion)
      && (event.previousVersion === null || versionIsValid(event.previousVersion)) && Object.hasOwn(labels, event.intent)
      && event.actor && ['id', 'name', 'email', 'role'].every(key => typeof event.actor[key as keyof typeof event.actor] === 'string')
      && typeof event.createdAt === 'string')) throw new Error('The exact saved revision history could not be verified.')
  return result
}

export function KnowledgeHistory({ articleId = null }: { articleId?: string | null }) {
  const [page, setPage] = useState(1)
  const [selection, setSelected] = useState<KnowledgeRevision | null>(null)
  const query = new URLSearchParams({ view: 'history', page: String(page), ...(articleId ? { id: articleId } : {}) })
  const { data, error, isLoading, isValidating, mutate } = useSWR(`/api/admin/knowledge?${query}`, readKnowledgeHistory, { shouldRetryOnError: false, keepPreviousData: false })
  const current = error ? null : data
  // A failed authorization/read or a changed page/scope must never retain an old private snapshot on screen.
  const selected = current?.events.find(event => event.id === selection?.id) || null
  const open = (event: KnowledgeRevision) => { setSelected(event) }
  return <section aria-label="Knowledge revision history" className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-2xl font-semibold"><History className="size-6" />Saved content history</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Open any column to read the exact saved revision, who changed it, and when. History is read-only. Editing the current draft creates a new revision and retains these records.</p></div><button type="button" disabled={isValidating} onClick={() => { setSelected(null); void mutate().catch(() => undefined) }} className={portalButton}><RefreshCw className="size-4" />Refresh history</button></header>
    <div className="flex flex-wrap gap-4 text-sm"><Link href="/admin/knowledge?manage=1" className="text-primary underline">Open current drafts</Link><Link href="/admin/crm" className="text-primary underline">Open actual customer and lead history</Link>{articleId ? <Link href="/admin/knowledge?history=all" className="text-primary underline">History across all articles</Link> : null}</div>
    {error ? <p role="alert" className="rounded-xl border border-destructive/30 p-5 text-sm">{error instanceof Error ? error.message : 'History is unavailable.'}</p> : isLoading || !current ? <p role="status" className="p-4 text-sm">Loading saved revisions…</p> : <>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-muted/40"><tr>{['Article', 'Action', 'Changed by', 'Email', 'Role', 'Recorded time', 'Revision'].map(label => <th key={label} scope="col" className="px-4 py-3 text-xs font-semibold">{label}</th>)}</tr></thead><tbody>{current.events.map(event => <tr key={event.id} className={`border-t border-border ${selected?.id === event.id ? 'bg-primary/5' : ''}`}>
        {[(event.document.draft || event.document.values).title, labels[event.intent], event.actor.name || 'Name not recorded', event.actor.email, roleLabels[event.actor.role as keyof typeof roleLabels] || event.actor.role, portalDate(event.createdAt), event.nextVersion.slice(0, 12)].map((value, index) => <td key={index} className="p-0 align-top"><button type="button" onClick={() => open(event)} aria-label={`Open saved ${['article', 'action', 'author', 'email', 'role', 'time', 'revision'][index]} for ${(event.document.draft || event.document.values).title}`} className="h-full min-h-12 w-full px-4 py-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">{value}</button></td>)}
      </tr>)}</tbody></table>{!current.events.length ? <p className="p-6 text-sm text-muted-foreground">No saved article changes were returned for this page. Built-in guidance is maintained with the application source; its customizable copies have their own saved history.</p> : null}</div>
      <nav className="flex items-center justify-between gap-3" aria-label="Content history pages"><button type="button" disabled={page <= 1 || isValidating} className={portalButton} onClick={() => { setSelected(null); setPage(value => value - 1) }}><ChevronLeft className="size-4" />Previous</button><span className="text-xs text-muted-foreground">Page {page} · Checked {portalDate(current.checkedAt)}</span><button type="button" disabled={!current.hasMore || page >= 1000 || isValidating} className={portalButton} onClick={() => { setSelected(null); setPage(value => value + 1) }}>Next<ChevronRight className="size-4" /></button></nav>
    </>}
    {selected ? <article aria-label="Exact historical content" className="space-y-4 rounded-xl border border-primary/30 bg-card p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase text-primary">Read-only saved revision</p><h3 className="mt-2 text-xl font-semibold">{(selected.document.draft || selected.document.values).title}</h3><p className="mt-2 text-sm text-muted-foreground">{labels[selected.intent]} · {portalDate(selected.createdAt)} · {selected.actor.name}</p></div><button type="button" className={portalButton} onClick={() => setSelected(null)}>Close revision</button></div>
      {selected.document.draft ? <section><h4 className="mb-2 text-sm font-semibold">Private draft at this revision</h4><p className="mb-3 text-xs text-muted-foreground">{selected.document.draft.sourceLabel}</p><pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border p-4 text-sm leading-7">{selected.document.draft.content}</pre></section> : null}
      {selected.document.status !== 'draft' ? <section><h4 className="mb-2 text-sm font-semibold">{selected.document.status === 'published' ? 'Published content at this revision' : 'Retained content after unpublication'}</h4><p className="mb-3 text-xs text-muted-foreground">{selected.document.values.sourceLabel}</p><pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border p-4 text-sm leading-7">{selected.document.values.content}</pre></section> : null}
      <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Full revision details and original values</summary><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(selected, null, 2)}</pre></details>
      <Link href={`/admin/knowledge?edit=${selected.articleId}`} className={portalButton}>Open current article for editing</Link>
    </article> : null}
  </section>
}
