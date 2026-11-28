'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Download, FileUp, RefreshCw, ShieldCheck } from 'lucide-react'
import { KNOWLEDGE_CATEGORIES, KNOWLEDGE_CATEGORY_LABELS, KNOWLEDGE_ROLES, type KnowledgeMutationResult, type KnowledgeValues } from '@/lib/knowledge-policy'
import { KNOWLEDGE_UPLOAD_MAX_BYTES, exactKnowledgeUploadReceipt, knowledgeTextHash, prepareKnowledgeUpload, type KnowledgeUpload } from '@/lib/knowledge-import'
import { portalButton, portalInput, portalRequest, roleLabels } from './portal-helpers'

type Props = { brands: Array<{ slug: string; label: string }> }
type SavedSection = { index: number; receipt: KnowledgeMutationResult }

export function KnowledgeUploadPanel({ brands }: Props) {
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<KnowledgeValues['category']>('general')
  const [partType, setPartType] = useState<KnowledgeValues['partType']>('general')
  const [brand, setBrand] = useState('')
  const [audience, setAudience] = useState<KnowledgeValues['audience']>([...KNOWLEDGE_ROLES])
  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(true)
  const [plan, setPlan] = useState<KnowledgeUpload | null>(null)
  const [saved, setSaved] = useState<SavedSection[]>([])
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [verified, setVerified] = useState(false)
  const working = useRef(false)
  const receiptCache = useRef<SavedSection[]>([])

  async function checkStorage() {
    setChecking(true); setReady(false); setError('')
    try {
      const value = await portalRequest('/api/admin/knowledge?page=1') as { storageReady?: unknown; page?: unknown; articles?: unknown }
      if (value?.storageReady !== true || value.page !== 1 || !Array.isArray(value.articles)) throw new Error('Knowledge storage is not ready for uploads. Saved content has not been confirmed.')
      setReady(true)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Knowledge storage is unavailable.') }
    finally { setChecking(false) }
  }
  useEffect(() => { void checkStorage() }, [])
  useEffect(() => {
    if (!started || verified) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [started, verified])

  async function prepare() {
    if (!file || working.current || started || !ready) return
    working.current = true; setBusy(true); setError('')
    try {
      if (!file.size || file.size > KNOWLEDGE_UPLOAD_MAX_BYTES) throw new Error('Choose a non-empty text file up to 1 MiB. Nothing was read or truncated.')
      const next = await prepareKnowledgeUpload(file.name, new Uint8Array(await file.arrayBuffer()), { title, category, partType, brand: brand || null, audience })
      receiptCache.current = []; setSaved([]); setPlan(next); setConfirmed(false); setVerified(false)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The complete upload could not be prepared.') }
    finally { working.current = false; setBusy(false) }
  }
  async function upload() {
    if (!plan || !confirmed || !ready || working.current || verified) return
    working.current = true; setBusy(true); setStarted(true); setError('')
    try {
      for (let index = receiptCache.current.length; index < plan.sections.length; index++) {
        const section = plan.sections[index]
        const response = await portalRequest('/api/admin/knowledge', { intent: 'create_draft', requestId: section.requestId, values: section.values })
        if (!exactKnowledgeUploadReceipt(response, section)) throw new Error(`Section ${index + 1} did not return an exact saved-text acknowledgment.`)
        if (receiptCache.current.some(item => item.receipt.document.id === response.document.id)) throw new Error('Two sections returned the same article. The upload needs review before continuing.')
        receiptCache.current = [...receiptCache.current, { index, receipt: response }]
        setSaved([...receiptCache.current])
      }
      const returnedText = receiptCache.current.map(item => item.receipt.document.draft!.content).join('')
      if (returnedText !== plan.text || await knowledgeTextHash(returnedText) !== plan.sha256) throw new Error('The saved sections did not match the complete original. Review the receipts before publication.')
      setVerified(true)
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : 'The server response was unavailable.'
      setError(`${detail} ${receiptCache.current.length}/${plan.sections.length} sections have exact acknowledgments. Keep this page open and retry the remaining sections with the same request IDs; an unacknowledged save may already exist.`)
    } finally { working.current = false; setBusy(false) }
  }
  function downloadOriginal() {
    if (!plan) return
    const url = URL.createObjectURL(new Blob([new TextEncoder().encode(plan.text)], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = plan.fileName; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const frozen = busy || started || Boolean(plan)
  return <section aria-label="Upload complete knowledge content" className="space-y-5">
    <header><h2 className="text-2xl font-semibold">Upload FAQs, rebuttals & reference content</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Keep every word, space and line break from a UTF-8 text, Markdown, CSV or JSON file up to 1 MiB. CSV and JSON are stored as their original text. Each ordered section becomes a private draft for review. Uploading does not publish or send a message.</p></header>
    {checking ? <p role="status" className="text-sm">Checking knowledge storage…</p> : !ready ? <button type="button" onClick={() => void checkStorage()} className={portalButton}><RefreshCw className="size-4" />Check storage again</button> : null}
    {error ? <p role="alert" className="whitespace-pre-wrap rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">{error}</p> : null}
    <fieldset disabled={frozen || !ready} className="grid gap-4 rounded-xl border border-border bg-card p-5 disabled:opacity-60 sm:grid-cols-2">
      <label className="space-y-2 text-sm font-medium sm:col-span-2">Original content file<input type="file" name="knowledgeFile" accept=".txt,.md,.csv,.json" className={portalInput} onChange={event => { const selected = event.target.files?.[0] || null; setFile(selected); setTitle(selected ? selected.name.replace(/\.[^.]+$/, '').slice(0, 120) : ''); setError('') }} /></label>
      <label className="space-y-2 text-sm font-medium sm:col-span-2">Article title<input name="uploadTitle" value={title} minLength={2} maxLength={120} className={portalInput} onChange={event => setTitle(event.target.value)} /></label>
      <label className="space-y-2 text-sm font-medium">Category<select name="uploadCategory" value={category} className={portalInput} onChange={event => setCategory(event.target.value as KnowledgeValues['category'])}>{KNOWLEDGE_CATEGORIES.map(key => <option key={key} value={key}>{KNOWLEDGE_CATEGORY_LABELS[key]}</option>)}</select></label>
      <label className="space-y-2 text-sm font-medium">Part type<select name="uploadPartType" value={partType} className={portalInput} onChange={event => setPartType(event.target.value as KnowledgeValues['partType'])}><option value="general">All other / general parts</option><option value="engine">Engine</option><option value="transmission">Transmission</option></select></label>
      <label className="space-y-2 text-sm font-medium sm:col-span-2">Brand<select name="uploadBrand" value={brand} className={portalInput} onChange={event => setBrand(event.target.value)}><option value="">All brands</option>{brands.map(item => <option key={item.slug} value={item.slug}>{item.label}</option>)}</select></label>
      <fieldset className="space-y-3 sm:col-span-2"><legend className="mb-2 text-sm font-semibold">Audience after separate publication</legend><div className="flex flex-wrap gap-4">{KNOWLEDGE_ROLES.map(role => <label key={role} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`upload-audience-${role}`} checked={audience.includes(role)} onChange={event => setAudience(event.target.checked ? [...audience, role] : audience.filter(value => value !== role))} />{roleLabels[role]}</label>)}</div></fieldset>
      <button type="button" disabled={!file || !audience.length} className={`${portalButton} sm:col-span-2`} onClick={() => void prepare()}><FileUp className="size-4" />Prepare and review complete file</button>
    </fieldset>
    {plan ? <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold">{plan.fileName}</h3><p className="mt-1 text-sm text-muted-foreground">{plan.bytes.toLocaleString()} original bytes · {plan.text.length.toLocaleString()} text units · {plan.sections.length} ordered sections · {saved.length} saved</p></div><button type="button" className={portalButton} onClick={downloadOriginal}><Download className="size-4" />Download exact original text</button></div>
      <p className="break-all font-mono text-xs text-muted-foreground">Original SHA-256: {plan.sha256}</p>
      <details className="rounded-lg border border-border p-4"><summary className="cursor-pointer text-sm font-semibold">Review every word of the original document</summary><pre className="mt-4 max-h-[28rem] overflow-auto whitespace-pre-wrap break-words text-sm leading-6">{plan.text}</pre></details>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="confirmUpload" className="mt-1" checked={confirmed} disabled={started || busy} onChange={event => setConfirmed(event.target.checked)} /><span>I reviewed the complete file and its audience. Save every section as a private draft, preserving the original text.</span></label>
      {verified ? <p role="status" className="flex items-start gap-2 rounded-lg border border-green-600/30 bg-green-600/5 p-4 text-sm"><ShieldCheck className="size-5 shrink-0" />All {plan.sections.length}/{plan.sections.length} sections were acknowledged. Their saved content matches the original text and SHA-256. Review each draft before publishing it for staff and AI retrieval.</p> : <button type="button" disabled={!confirmed || busy || !ready} onClick={() => void upload()} className={`${portalButton} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}>{busy ? 'Saving and checking each section…' : started ? 'Retry / continue this exact upload' : `Save all ${plan.sections.length} sections as private drafts`}</button>}
      {!started ? <button type="button" disabled={busy} className={`${portalButton} ml-2`} onClick={() => { setPlan(null); setConfirmed(false) }}>Change file or settings</button> : null}
      <ol className="divide-y divide-border">{plan.sections.map((section, index) => { const done = saved.find(item => item.index === index); return <li key={section.requestId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span>{section.values.title} · {section.values.content.length.toLocaleString()} text units</span>{done ? <Link href={`/admin/knowledge?edit=${done.receipt.document.id}`} className="text-primary underline">Open saved section {index + 1}</Link> : <span className="text-muted-foreground">{started && index === saved.length ? 'Awaiting exact acknowledgment' : 'Not uploaded'}</span>}</li> })}</ol>
      <p className="text-xs leading-5 text-muted-foreground">Keep this page open until every section is confirmed. The list above distinguishes saved sections from unfinished work. The original file remains your source for any later review.</p>
    </div> : null}
  </section>
}
