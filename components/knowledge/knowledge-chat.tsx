'use client'

import Link from 'next/link'
import { knowledgeChatNavigation, type KnowledgeChatWorkspace } from '@/lib/knowledge-chat-navigation'

const button = 'rounded-md border border-border px-3 py-2 text-left text-xs font-semibold hover:bg-muted disabled:opacity-50'
export function KnowledgeChatShortcuts({ workspace, busy, onDraft }: { workspace: KnowledgeChatWorkspace; busy: boolean; onDraft: (prompt: string) => void }) {
  const navigation = knowledgeChatNavigation(workspace)
  return <section aria-label="AUAPW knowledge shortcuts" className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
    <div><h3 className="text-xs font-bold uppercase tracking-wide">AUAPW Knowledge</h3><p className="mt-1 text-xs text-muted-foreground">Search published company guidance. Choose a collection, then add your question before sending.</p></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{navigation.collections.map(item => <div key={item.id} className="flex flex-col gap-1"><button type="button" disabled={busy} onClick={() => onDraft(item.prompt)} className={button}>{item.label}</button><Link href={item.sourceUrl} className="px-1 text-[11px] text-primary underline" aria-label={`Open ${item.label} collection`}>Open collection</Link></div>)}</div>
    {navigation.administration.length ? <div className="border-t border-border pt-3"><p className="mb-2 text-[11px] text-muted-foreground">Administrator review · drafts and saved history stay separate from published answers.</p><div className="grid gap-2 sm:grid-cols-3">{navigation.administration.map(item => <div key={item.id} className="flex flex-col gap-1"><button type="button" disabled={busy} onClick={() => onDraft(item.prompt)} className={button}>{item.label}</button><Link href={item.sourceUrl} className="px-1 text-[11px] text-primary underline" aria-label={`Open ${item.label} workspace`}>Open workspace</Link></div>)}</div></div> : null}
  </section>
}

const knowledgeTools = new Set(['getKnowledgeWorkspace', 'searchPartsKnowledge', 'readPartsKnowledge', 'searchManagedKnowledge', 'readManagedKnowledge', 'listKnowledgeRevisions', 'readKnowledgeRevision'])
const privateTools = new Set(['searchManagedKnowledge', 'readManagedKnowledge', 'listKnowledgeRevisions', 'readKnowledgeRevision'])
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const text = (value: unknown, max = 500): string | null => typeof value === 'string' && value.length <= max ? value : null
function sourceHref(value: unknown, workspace: KnowledgeChatWorkspace) {
  if (typeof value !== 'string' || value.length > 300 || !value.startsWith(`/${workspace}/knowledge`)) return null
  try {
    const url = new URL(value, 'https://auapw.invalid')
    if (url.origin !== 'https://auapw.invalid' || url.pathname !== `/${workspace}/knowledge` || url.hash) return null
    for (const [key, value] of url.searchParams) {
      if (key === 'collection' && ['all', 'faq', 'rebuttal', 'history'].includes(value)) continue
      if (key === 'articleId' && /^[a-zA-Z0-9-]{1,150}$/.test(value)) continue
      if (workspace === 'admin' && ((['manage', 'upload'].includes(key) && value === '1') || (['edit', 'history'].includes(key) && (value === 'all' && key === 'history' || /^[a-f0-9-]{36}$/i.test(value))))) continue
      return null
    }
    return url.pathname + url.search
  } catch { return null }
}

/** Render tool-confirmed knowledge as text and exact local source links. Model
 * prose and saved article HTML never become executable markup or arbitrary URLs. */
export function KnowledgeToolEvidence({ name, output, workspace }: { name: string; output: unknown; workspace: KnowledgeChatWorkspace }) {
  if (!knowledgeTools.has(name) || !record(output)) return null
  if (privateTools.has(name) && workspace !== 'admin') return <p role="alert" className="text-xs text-destructive">Private knowledge review is available only in the administrator workspace.</p>
  if (output.available !== true) return null
  const source = sourceHref(output.sourceUrl, workspace)
  const rows = [output.articles, output.revisions, output.collections, workspace === 'admin' ? output.administration : null].flatMap(value => Array.isArray(value) ? value.filter(record).slice(0, 20) : [])
  const article = record(output.article) ? output.article : null
  const revision = record(output.revision) ? output.revision : null
  const document = workspace === 'admin' ? record(output.document) ? output.document : revision && record(revision.document) ? revision.document : null : null
  const sections = [
    ...(article && text(article.content, 24000) !== null ? [{ label: text(article.title, 160) || 'Published article', content: text(article.content, 24000)! }] : []),
    ...(document ? [['published', revision ? 'Published at this saved revision' : 'Current published content'], ['draft', 'Private draft · review only'], ['retained', 'Retained unpublished content']].flatMap(([key, label]) => record(document[key]) && text(document[key].content, 24000) !== null ? [{ label, content: text(document[key].content, 24000)! }] : []) : []),
  ]
  return <section aria-label="Knowledge source evidence" className="w-full space-y-3 rounded-lg border border-primary/25 bg-background p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">{name === 'getKnowledgeWorkspace' ? 'AUAPW knowledge workspace' : privateTools.has(name) ? 'Administrator knowledge review' : 'Published knowledge sources'}</h4>{source ? <Link href={source} className="text-primary underline">Open source workspace</Link> : null}</div>
    {text(output.checkedAt, 80) ? <p className="text-muted-foreground">Checked {String(output.checkedAt)}</p> : null}
    {text(output.note, 2000) ? <p className="leading-5 text-muted-foreground">{String(output.note)}</p> : null}
    {output.found === false ? <p>No exact article or revision was returned for this reference.</p> : null}
    {rows.length ? <ul className="space-y-2">{rows.map((row, index) => {
      const href = sourceHref(row.sourceUrl, workspace), title = text(row.title, 160) || text(row.label, 160) || 'Knowledge source'
      return <li key={`${String(row.id || row.revisionId || index)}`} className="rounded-md border border-border p-2"><p className="font-medium">{href ? <Link href={href} className="text-primary underline">{title}</Link> : title}</p>{text(row.summary, 500) ? <p className="mt-1 text-muted-foreground">{String(row.summary)}</p> : null}{text(row.version, 64) ? <p className="mt-1 break-all font-mono text-[10px]">Version {String(row.version)}</p> : null}{text(row.status, 30) ? <p className="mt-1">{String(row.status)}{row.hasDraft === true ? ' · Private draft exists' : ''}</p> : null}</li>
    })}</ul> : null}
    {typeof output.page === 'number' ? <p className="text-muted-foreground">Page {output.page}{output.hasMore === true ? ' · More results are available; this is not the complete collection.' : ''}</p> : null}
    {article && text(article.version, 64) || document && text(document.version, 64) ? <p className="break-all font-mono text-[10px]">Version {String(article?.version || document?.version)}</p> : null}
    {sections.map(section => <details key={section.label} className="rounded-md border border-border p-2"><summary className="cursor-pointer font-medium">{section.label}</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs leading-6">{section.content}</pre></details>)}
  </section>
}
