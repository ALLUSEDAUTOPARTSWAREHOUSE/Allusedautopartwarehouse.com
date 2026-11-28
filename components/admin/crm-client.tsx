'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Plus, RefreshCw, Search, ClipboardList, Phone, ArrowUpRight } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import type { CrmContact, CrmContactDetail, CrmLead, CrmOrder, CrmSnapshot, CrmTask, CrmTaskStatus, CrmView } from '@/lib/crm-policy'

const VIEWS: { key: CrmView; label: string }[] = [{ key: 'contacts', label: 'Contacts' }, { key: 'leads', label: 'Lead pipeline' }, { key: 'orders', label: 'Orders' }, { key: 'tasks', label: 'Follow-up tasks' }]
const STATUSES: Record<CrmView, string[]> = {
  contacts: [], leads: ['new', 'contacted', 'quoted', 'won', 'lost'],
  orders: ['pending', 'reserved_pending_fitment', 'confirmed', 'paid', 'shipped', 'delivered', 'cancelled'],
  tasks: ['open', 'in_progress', 'completed', 'cancelled'],
}
const field = 'mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-50'
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'
const primaryButton = `${button} border-primary bg-primary text-primary-foreground hover:bg-primary/90`
const cell = 'border-b border-border p-3 align-top'
const friendly = (value: string) => value.replaceAll('_', ' ')
const when = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : '—'
const money = (value: number | null) => value !== null && Number.isFinite(value) ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value) : '—'
function localDate(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function sourceLink(value: string | null) {
  return value && /^\/admin\/(?:orders|quotes)\?recordId=[^#\s]+$/.test(value) ? value : null
}
function SourceLink({ url, children }: { url: string | null; children: React.ReactNode }) {
  const href = sourceLink(url)
  return href ? <Link href={href} className="inline-flex items-center gap-1 text-primary underline">{children}<ArrowUpRight className="size-3" aria-hidden="true" /></Link> : <span>{children}</span>
}
class CrmRequestError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message) }
}
async function request(url: string, init?: RequestInit) {
  let response: Response
  try { response = await fetch(url, { cache: 'no-store', credentials: 'include', ...init }) } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new CrmRequestError('The response was not received. Check the latest records before repeating a save.', true)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new CrmRequestError(typeof data?.error === 'string' ? data.error : `The request failed (HTTP ${response.status}).`, response.status >= 500 || response.status === 409)
  if (!data || typeof data !== 'object') throw new CrmRequestError('The response could not be verified. Reload the records before repeating a save.', true)
  return data
}
function validSnapshot(value: unknown, view: CrmView): value is CrmSnapshot {
  if (!value || typeof value !== 'object') return false
  const data = value as CrmSnapshot
  return data.available === true && data.view === view && data.currency === 'USD' && typeof data.checkedAt === 'string'
    && Array.isArray(data.items) && Array.isArray(data.owners) && Array.isArray(data.pipeline)
    && Boolean(data.summary && data.pagination && Number.isInteger(data.pagination.total) && Number.isInteger(data.pagination.page))
}
type Editor = { kind: 'contact' } | { kind: 'task'; existing: CrmTask | null }
type TaskForm = { contactKey: string; title: string; ownerId: string; dueAt: string; status: CrmTaskStatus; sourceType: 'order' | 'quote' | ''; sourceId: string }
const emptyTask: TaskForm = { contactKey: '', title: '', ownerId: '', dueAt: '', status: 'open', sourceType: '', sourceId: '' }

export function CrmClient() {
  const [view, setView] = useState<CrmView>('contacts')
  const [snapshot, setSnapshot] = useState<CrmSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [scope, setScope] = useState('operational')
  const [notice, setNotice] = useState('')
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [detail, setDetail] = useState<CrmContactDetail | null>(null)
  const [detailError, setDetailError] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [note, setNote] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [contactForm, setContactForm] = useState({ name: '', email: '', phone: '', company: '' })
  const [taskForm, setTaskForm] = useState<TaskForm>({ ...emptyTask })
  const [contactSearch, setContactSearch] = useState('')
  const [contactMatches, setContactMatches] = useState<CrmContact[]>([])
  const [searchingContacts, setSearchingContacts] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const readSequence = useRef(0)
  const detailSequence = useRef(0)
  const saveInFlight = useRef(false)
  const scopeRef = useRef('operational')

  const loadIndex = useCallback(async (nextView: CrmView, page = 1, query = '', nextStatus = '', signal?: AbortSignal) => {
    const sequence = ++readSequence.current
    setLoading(true); setLoadError('')
    try {
      const params = new URLSearchParams({ view: nextView, page: String(page), pageSize: '25', search: query, scope: scopeRef.current, ...(nextStatus ? { status: nextStatus } : {}) })
      const data = await request(`/api/admin/crm?${params}`, { signal })
      if (!validSnapshot(data, nextView)) throw new Error('The CRM response is incomplete; records and totals could not be verified.')
      if (sequence === readSequence.current && !signal?.aborted) setSnapshot(data)
    } catch (error) {
      if (sequence === readSequence.current && !signal?.aborted) setLoadError(error instanceof Error ? error.message : 'CRM records are unavailable.')
    } finally {
      if (sequence === readSequence.current && !signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadIndex('contacts', 1, '', '', controller.signal)
    return () => controller.abort()
  }, [loadIndex])

  async function openContact(key: string) {
    const sequence = ++detailSequence.current
    setDetailKey(key); setDetail(null); setDetailError(''); setNote(''); setSaveError(''); setUncertain(false)
    try {
      const data = await request(`/api/admin/crm/contacts/${encodeURIComponent(key)}?scope=${scopeRef.current}`)
      if (data.requestedKey !== key || data.resolution?.requestedKey !== key || data.resolution?.canonicalKey !== data.contact?.key || data.resolution?.alias !== (key !== data.contact?.key) || data.resolution?.reason !== (key === data.contact?.key ? 'source_key' : 'current_unique_alias') || !['leads', 'orders', 'tasks', 'notes'].every(name => Array.isArray(data[name])) || !data.limits || !data.truncated) throw new Error('The contact record could not be verified.')
      if (sequence === detailSequence.current) { setDetail(data); setOwnerId(data.contact.ownerId ?? '') }
    } catch (error) {
      if (sequence === detailSequence.current) setDetailError(error instanceof Error ? error.message : 'Contact details are unavailable.')
    }
  }

  function changeView(nextView: CrmView, nextStatus = '') {
    setView(nextView); setStatus(nextStatus); setSearch('')
    void loadIndex(nextView, 1, '', nextStatus)
  }
  function changeScope(nextScope: string) {
    if (!['operational', 'test', 'unreviewed', 'all'].includes(nextScope)) return
    scopeRef.current = nextScope; setScope(nextScope); setSnapshot(null)
    ++detailSequence.current; setDetailKey(null); setDetail(null); setDetailError(''); setContactMatches([])
    void loadIndex(view, 1, search, status)
  }
  function openCreateContact() {
    setContactForm({ name: '', email: '', phone: '', company: '' }); setSaveError(''); setUncertain(false); setEditor({ kind: 'contact' })
  }
  function openTask(existing: CrmTask | null = null, contact?: CrmContact, source?: { type: 'quote' | 'order'; id: string }) {
    setTaskForm(existing ? { contactKey: existing.contactKey, title: existing.title, ownerId: existing.ownerId, dueAt: localDate(existing.dueAt), status: existing.status, sourceType: existing.sourceType ?? '', sourceId: existing.sourceId ?? '' }
      : { ...emptyTask, contactKey: contact?.key ?? '', ownerId: contact?.ownerId ?? '', sourceType: source?.type ?? '', sourceId: source?.id ?? '' })
    setContactMatches(contact ? [contact] : []); setContactSearch(''); setSaveError(''); setUncertain(false); setEditor({ kind: 'task', existing })
  }
  async function findContacts() {
    setSearchingContacts(true); setSaveError('')
    try {
      const data = await request(`/api/admin/crm?${new URLSearchParams({ view: 'contacts', search: contactSearch, page: '1', pageSize: '25', scope: scopeRef.current })}`)
      if (!validSnapshot(data, 'contacts')) throw new Error('Contact search returned an invalid result.')
      setContactMatches(data.items as CrmContact[])
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Contact search failed.') } finally { setSearchingContacts(false) }
  }
  async function save(action: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST') {
    if (saveInFlight.current || uncertain) return false
    saveInFlight.current = true; setSaving(true); setSaveError(''); setNotice('')
    try {
      const data = await request('/api/admin/crm', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
      const expected = action.action === 'create_contact' ? 'contact' : action.action === 'add_note' ? 'note' : action.action === 'assign_contact' ? 'assignment' : 'task'
      if (data.success !== true || !data[expected]) throw new CrmRequestError('The save response could not be verified. Check the current record before repeating this action.', true)
      setNotice(action.action === 'add_note' ? 'Contact note saved.' : action.action === 'assign_contact' ? 'CRM contact owner saved. Source order and lead assignments are unchanged.' : action.action === 'create_contact' ? 'Contact saved in the CRM.' : 'Follow-up task saved.')
      setEditor(null); setNote('')
      await loadIndex(view, 1, search, status)
      if (action.action === 'create_contact' && typeof data.contact.key === 'string') await openContact(data.contact.key)
      else if (detailKey) await openContact(detailKey)
      return true
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The save failed.')
      if (error instanceof CrmRequestError && error.uncertain) setUncertain(true)
      return false
    } finally { saveInFlight.current = false; setSaving(false) }
  }
  async function submitEditor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editor?.kind === 'contact') {
      if (!contactForm.email.trim() && contactForm.phone.replace(/\D/g, '').length < 7) { setSaveError('Enter a valid email or phone number for this contact.'); return }
      await save({ action: 'create_contact', contact: contactForm })
    } else if (editor?.kind === 'task') {
      let dueAt: string | null = null
      if (taskForm.dueAt) {
        const parsed = new Date(taskForm.dueAt)
        if (!Number.isFinite(parsed.getTime())) { setSaveError('Choose a valid due date and time.'); return }
        dueAt = parsed.toISOString()
      }
      if (editor.existing) await save({ action: 'update_task', id: editor.existing.id, patch: { title: taskForm.title, ownerId: taskForm.ownerId, dueAt, status: taskForm.status, expectedUpdatedAt: editor.existing.updatedAt } }, 'PATCH')
      else await save({ action: 'create_task', task: { contactKey: taskForm.contactKey, title: taskForm.title, ownerId: taskForm.ownerId, dueAt, ...(taskForm.sourceType && taskForm.sourceId ? { sourceType: taskForm.sourceType, sourceId: taskForm.sourceId } : {}) } })
    }
  }

  const current = snapshot?.view === view ? snapshot : null
  const owners = snapshot?.owners ?? []
  const disabled = saving || loading || !snapshot || Boolean(loadError)
  const headers: Record<CrmView, string[]> = {
    contacts: ['Customer', 'Email', 'Phone', 'Company', 'Contact source', 'CRM owner', 'Orders', 'Leads', 'Paid-order total (USD)', 'Last activity'],
    leads: ['Lead reference', 'Requested part', 'Source status', 'Quote amount (USD)', 'Created', 'Updated', 'Contact', 'Source record'],
    orders: ['Order number', 'Source status', 'Amount (USD)', 'Created', 'Updated', 'Contact', 'Source record'],
    tasks: ['Follow-up task', 'Status', 'Owner', 'Due time', 'Updated', 'Completed', 'Contact', 'Linked source record'],
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Customer CRM</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Customer contacts, source lead and order records, assigned follow-ups, and recorded notes in this dashboard.</p></div><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={disabled} onClick={() => openTask()}><ClipboardList className="size-4" aria-hidden="true" />Create follow-up</button><button type="button" className={primaryButton} disabled={disabled} onClick={openCreateContact}><Plus className="size-4" aria-hidden="true" />Create contact</button></div></header>
      {notice ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">{notice}</p> : null}
      {loadError ? <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><p>{loadError}</p><p className="mt-1">{snapshot ? 'Any visible totals are from the previous verified read.' : 'No CRM totals or empty records could be confirmed.'}</p><button type="button" className={`${button} mt-3`} onClick={() => void loadIndex(view, 1, search, status)}>Retry CRM read</button></div> : null}
      {snapshot ? <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[['Contacts', snapshot.summary.contacts], ['Source leads', snapshot.summary.leads], ['Source orders', snapshot.summary.orders], ['Open follow-ups', snapshot.summary.openTasks], ['Overdue follow-ups', snapshot.summary.overdueTasks]].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{Number(value).toLocaleString()}</p></div>)}</div>
        <p className="text-xs leading-5 text-muted-foreground">Checked {when(snapshot.checkedAt)}. {snapshot.note}</p>
        <section aria-labelledby="crm-pipeline" className="rounded-xl border border-border bg-card p-4"><h2 id="crm-pipeline" className="text-sm font-semibold">Lead pipeline · source status</h2><div className="mt-3 flex flex-wrap gap-2">{snapshot.pipeline.map(stage => <button type="button" key={stage.status} className={button} onClick={() => changeView('leads', stage.status)}><span className="capitalize">{friendly(stage.status)}</span><span className="rounded bg-muted px-2 py-0.5 text-xs tabular-nums">{stage.count}</span></button>)}</div><p className="mt-3 text-xs text-muted-foreground">Open a source lead to update its saved status. CRM ownership and follow-up tasks do not reassign source orders or leads.</p></section>
      </> : null}
      <div className="flex flex-wrap items-center justify-between gap-3"><div role="group" aria-label="CRM record view" className="flex flex-wrap gap-2">{VIEWS.map(item => <button type="button" key={item.key} aria-pressed={view === item.key} className={`${button} ${view === item.key ? 'border-primary bg-primary/10 text-primary' : ''}`} onClick={() => changeView(item.key)}>{item.label}</button>)}</div><Link href="/admin/communications" className="inline-flex items-center gap-2 text-sm text-primary underline"><Phone className="size-4" aria-hidden="true" />Phone & email indexes</Link></div>
      <form aria-label="Search CRM records" className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void loadIndex(view, 1, search, status) }}><label className="text-xs font-medium">Record scope<select name="recordScope" className={field} value={scope} disabled={saving || uncertain} onChange={event => changeScope(event.target.value)}><option value="operational">Operational · exclude confirmed tests</option><option value="test">Confirmed tests</option><option value="unreviewed">Classification not reviewed</option><option value="all">All records</option></select></label><label className="min-w-56 flex-1 text-xs font-medium">Search this record index<input className={field} maxLength={160} value={search} onChange={event => setSearch(event.target.value)} placeholder="Customer, email, reference, or task…" /></label>{STATUSES[view].length ? <label className="text-xs font-medium">Status<select className={field} value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{STATUSES[view].map(value => <option key={value} value={value}>{friendly(value)}</option>)}</select></label> : null}<button type="submit" className={button} disabled={loading}><Search className="size-4" aria-hidden="true" />Search</button><button type="button" className={button} disabled={loading} onClick={() => void loadIndex(view, current?.pagination.page ?? 1, search, status)}><RefreshCw className="size-4" aria-hidden="true" />Refresh</button></form>
      {loading ? <p role="status" className="text-sm text-muted-foreground">Reading CRM records…</p> : null}
      {current && !loading && !loadError ? <>
        {current.items.length ? <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[1150px] text-left text-xs"><caption className="sr-only">{VIEWS.find(item => item.key === view)?.label}; all columns are available by horizontal scrolling</caption><thead className="bg-muted/40"><tr>{headers[view].map(label => <th key={label} scope="col" className={`${cell} font-semibold`}>{label}</th>)}</tr></thead><tbody>{current.items.map(item => {
          if (view === 'contacts') { const row = item as CrmContact; return <tr key={row.key}><th scope="row" className={`${cell} font-medium`}><button type="button" className="text-left text-primary underline" onClick={() => void openContact(row.key)}>{row.name}</button></th><td className={`${cell} break-all`}>{row.email ?? '—'}</td><td className={`${cell} whitespace-nowrap`}>{row.phone ?? '—'}</td><td className={cell}>{row.company ?? '—'}</td><td className={cell}>{row.manual ? 'CRM contact' : 'Source customer records'}</td><td className={cell}>{row.ownerName ?? 'Unassigned'}</td><td className={cell}>{row.ordersCount}</td><td className={cell}>{row.leadsCount}</td><td className={`${cell} whitespace-nowrap`}>{money(row.paidTotal)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.lastActivity)}</td></tr> }
          if (view === 'leads') { const row = item as CrmLead; return <tr key={row.id}><th scope="row" className={`${cell} font-medium`}>{row.reference}</th><td className={cell}>{row.part}</td><td className={cell}>{friendly(row.status)}</td><td className={cell}>{money(row.quoteAmount)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.createdAt)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.updatedAt)}</td><td className={cell}><button type="button" className="text-primary underline" onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}><SourceLink url={row.sourceUrl}>Open lead {row.id}</SourceLink></td></tr> }
          if (view === 'orders') { const row = item as CrmOrder; return <tr key={row.id}><th scope="row" className={`${cell} font-medium`}>{row.orderNumber}</th><td className={cell}>{friendly(row.status)}</td><td className={cell}>{money(row.totalAmount)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.createdAt)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.updatedAt)}</td><td className={cell}><button type="button" className="text-primary underline" onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}><SourceLink url={row.sourceUrl}>Open order</SourceLink></td></tr> }
          const row = item as CrmTask; return <tr key={row.id}><th scope="row" className={`${cell} font-medium`}><button type="button" className="text-left text-primary underline" onClick={() => openTask(row)}>{row.title}</button></th><td className={cell}>{friendly(row.status)}</td><td className={cell}>{row.ownerName ?? 'Owner unavailable'}</td><td className={`${cell} whitespace-nowrap`}>{when(row.dueAt)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.updatedAt)}</td><td className={`${cell} whitespace-nowrap`}>{when(row.completedAt)}</td><td className={cell}><button type="button" className="text-primary underline" onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}>{row.sourceUrl ? <SourceLink url={row.sourceUrl}>{row.sourceType} {row.sourceId}</SourceLink> : 'Contact follow-up'}</td></tr>
        })}</tbody></table></div> : <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No matching {VIEWS.find(item => item.key === view)?.label.toLowerCase()} were returned for this search.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"><p>{current.pagination.total.toLocaleString()} matching records · Page {current.pagination.page} · {current.pagination.pageSize} per page</p><div className="flex gap-2"><button type="button" className={button} disabled={current.pagination.page <= 1} onClick={() => void loadIndex(view, current.pagination.page - 1, search, status)}>Previous</button><button type="button" className={button} disabled={!current.pagination.hasMore} onClick={() => void loadIndex(view, current.pagination.page + 1, search, status)}>Next</button></div></div>
      </> : null}

      <Dialog open={Boolean(detailKey) && !editor} onOpenChange={open => { if (!open && !saving) { ++detailSequence.current; setDetailKey(null) } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" showCloseButton={!saving}>
          <DialogHeader><DialogTitle>{detail?.contact.name ?? 'Customer contact'}</DialogTitle><DialogDescription>Linked source records, CRM ownership, follow-up tasks and dated notes.</DialogDescription></DialogHeader>
          {detailError ? <p role="alert" className="text-sm text-destructive">{detailError}</p> : !detail ? <p role="status" className="text-sm text-muted-foreground">Loading this contact…</p> : <div className="space-y-5">
            <dl className="grid gap-3 rounded-lg bg-muted/30 p-4 text-sm sm:grid-cols-2">{[['Email', detail.contact.email], ['Phone', detail.contact.phone], ['Company', detail.contact.company], ['Paid-order total (USD)', money(detail.contact.paidTotal)]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-all font-medium">{value ?? '—'}</dd></div>)}</dl>
            <p className="text-xs text-muted-foreground">Checked {when(detail.checkedAt)}. Paid-order totals reflect recorded paid, shipped and delivered orders; they are not reconciled revenue.</p>
            {saveError ? <p role="alert" className="rounded border border-destructive/30 p-3 text-sm text-destructive">{saveError}</p> : null}
            {uncertain ? <button type="button" className={button} onClick={() => detailKey && void openContact(detailKey)}>Reload contact before another save</button> : null}
            <form aria-label="Assign CRM contact owner" className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void save({ action: 'assign_contact', assignment: { contactKey: detail.contact.key, ownerId: ownerId || null } }) }}><label className="min-w-52 flex-1 text-sm font-medium">CRM contact owner<select className={field} value={ownerId} disabled={saving || uncertain} onChange={event => setOwnerId(event.target.value)}><option value="">Unassigned</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name} · {friendly(owner.role)}</option>)}</select></label><button type="submit" className={button} disabled={saving || uncertain}>Save CRM owner</button></form>
            <section><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Follow-up tasks</h3><button type="button" className={button} disabled={saving} onClick={() => openTask(null, detail.contact)}>Create linked follow-up</button></div><p className="mt-1 text-xs text-muted-foreground">Tasks organize assigned work; they do not send messages or place calls automatically.</p>{detail.tasks.length ? <ul className="mt-3 divide-y divide-border rounded-lg border border-border">{detail.tasks.map(task => <li key={task.id} className="p-3"><button type="button" className="text-left text-sm font-medium text-primary underline" onClick={() => openTask(task, detail.contact)}>{task.title}</button><p className="mt-1 text-xs text-muted-foreground">{friendly(task.status)} · {task.ownerName ?? 'Owner unavailable'} · Due {when(task.dueAt)}</p>{task.sourceUrl ? <p className="mt-1 text-xs"><SourceLink url={task.sourceUrl}>{task.sourceType} {task.sourceId}</SourceLink></p> : null}</li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No follow-up tasks returned for this contact.</p>}{detail.truncated.tasks ? <p className="mt-2 text-xs text-muted-foreground">Showing the most recent {detail.limits.tasks} tasks. Use the task index for the full searchable list.</p> : null}</section>
            <section><h3 className="font-semibold">Source leads & orders</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-border p-3"><h4 className="text-sm font-medium">Leads</h4>{detail.leads.length ? <ul className="mt-2 space-y-3">{detail.leads.map(lead => <li key={lead.id} className="text-xs"><SourceLink url={lead.sourceUrl}>{lead.reference}</SourceLink><p className="mt-1">{lead.part} · {friendly(lead.status)} · {money(lead.quoteAmount)}</p><button type="button" className="mt-1 text-primary underline" disabled={saving} onClick={() => openTask(null, detail.contact, { type: 'quote', id: lead.id })}>Create lead follow-up</button></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No linked leads returned.</p>}{detail.truncated.leads ? <p className="mt-2 text-xs text-muted-foreground">Latest {detail.limits.leads} leads shown; search the lead index for more.</p> : null}</div><div className="rounded-lg border border-border p-3"><h4 className="text-sm font-medium">Orders</h4>{detail.orders.length ? <ul className="mt-2 space-y-3">{detail.orders.map(order => <li key={order.id} className="text-xs"><SourceLink url={order.sourceUrl}>{order.orderNumber}</SourceLink><p className="mt-1">{friendly(order.status)} · {money(order.totalAmount)}</p><button type="button" className="mt-1 text-primary underline" disabled={saving} onClick={() => openTask(null, detail.contact, { type: 'order', id: order.id })}>Create order follow-up</button></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No linked orders returned.</p>}{detail.truncated.orders ? <p className="mt-2 text-xs text-muted-foreground">Latest {detail.limits.orders} orders shown; search the order index for more.</p> : null}</div></div></section>
            <section><h3 className="font-semibold">Contact notes</h3><form aria-label="Add CRM contact note" className="mt-3 space-y-2" onSubmit={event => { event.preventDefault(); void save({ action: 'add_note', note: { contactKey: detail.contact.key, body: note } }) }}><label className="block text-sm">Observed result or next step<textarea name="contactNote" className={field} value={note} rows={3} maxLength={4000} required disabled={saving || uncertain} onChange={event => setNote(event.target.value)} /></label><button type="submit" className={button} disabled={saving || uncertain || !note.trim()}>Save contact note</button></form>{detail.notes.length ? <ol className="mt-4 space-y-3">{detail.notes.map(item => <li key={item.id} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{item.authorName} · {when(item.createdAt)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.body}</p></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">No contact notes recorded.</p>}{detail.truncated.notes ? <p className="mt-2 text-xs text-muted-foreground">Showing the latest {detail.limits.notes} notes.</p> : null}</section>
          </div>}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editor)} onOpenChange={open => { if (!open && !saving) setEditor(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" showCloseButton={!saving}>
          <DialogHeader><DialogTitle>{editor?.kind === 'contact' ? 'Create CRM contact' : editor?.existing ? 'Edit follow-up task' : 'Create follow-up task'}</DialogTitle><DialogDescription>{editor?.kind === 'contact' ? 'Add a real contact with an email or phone number. No message is sent.' : 'Assign an internal follow-up to an active sales or support user. This does not change source order or lead assignments.'}</DialogDescription></DialogHeader>
          <form aria-label="Save CRM contact or task" className="space-y-4" aria-busy={saving} onSubmit={submitEditor}>
            {saveError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{saveError}</p> : null}
            <fieldset disabled={saving || uncertain} className="space-y-3 disabled:opacity-60"><legend className="sr-only">{editor?.kind === 'contact' ? 'Contact details' : 'Task details'}</legend>
              {editor?.kind === 'contact' ? <>
                <label className="block text-sm font-medium">Name<input name="name" className={field} value={contactForm.name} maxLength={120} required onChange={event => setContactForm(current => ({ ...current, name: event.target.value }))} /></label>
                <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Email<input name="email" type="email" className={field} value={contactForm.email} maxLength={200} onChange={event => setContactForm(current => ({ ...current, email: event.target.value }))} /></label><label className="block text-sm font-medium">Phone<input name="phone" type="tel" className={field} value={contactForm.phone} maxLength={40} onChange={event => setContactForm(current => ({ ...current, phone: event.target.value }))} /></label></div><p className="text-xs text-muted-foreground">Provide at least one valid email or phone number.</p>
                <label className="block text-sm font-medium">Company <span className="font-normal text-muted-foreground">(optional)</span><input name="company" className={field} value={contactForm.company} maxLength={160} onChange={event => setContactForm(current => ({ ...current, company: event.target.value }))} /></label>
              </> : <>
                {editor?.kind === 'task' && !editor.existing ? <div className="rounded-lg border border-border p-3"><label className="block text-sm font-medium">Find a contact<input name="contactSearch" className={field} value={contactSearch} maxLength={160} placeholder="Name, email, or phone" onChange={event => setContactSearch(event.target.value)} /></label><button type="button" className={`${button} mt-2`} disabled={searchingContacts} onClick={() => void findContacts()}>{searchingContacts ? 'Searching…' : 'Find contacts'}</button><label className="mt-3 block text-sm font-medium">Contact<select name="contactKey" className={field} required value={taskForm.contactKey} onChange={event => setTaskForm(current => ({ ...current, contactKey: event.target.value, sourceType: '', sourceId: '' }))}><option value="">Choose a returned contact</option>{contactMatches.map(contact => <option key={contact.key} value={contact.key}>{contact.name} · {contact.email ?? contact.phone}</option>)}</select></label><p className="mt-2 text-xs text-muted-foreground">Search returns up to 25 matching contacts.</p></div> : <p className="rounded-lg bg-muted p-3 text-xs">This task remains attached to its original contact and source record.</p>}
                <label className="block text-sm font-medium">Follow-up task<input name="title" className={field} value={taskForm.title} minLength={3} maxLength={200} required onChange={event => setTaskForm(current => ({ ...current, title: event.target.value }))} /></label>
                <label className="block text-sm font-medium">Assigned user<select name="ownerId" className={field} value={taskForm.ownerId} required onChange={event => setTaskForm(current => ({ ...current, ownerId: event.target.value }))}><option value="">Choose active sales or support staff</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name} · {friendly(owner.role)}</option>)}</select></label>
                {!owners.length ? <p className="text-xs text-muted-foreground">No eligible owners were returned. <Link href="/admin/team" className="text-primary underline">Create or activate a sales/support user</Link>.</p> : null}
                <label className="block text-sm font-medium">Due date & time <span className="font-normal text-muted-foreground">(local time, optional)</span><input name="dueAt" type="datetime-local" className={field} value={taskForm.dueAt} onChange={event => setTaskForm(current => ({ ...current, dueAt: event.target.value }))} /></label>
                {editor?.kind === 'task' && editor.existing ? <label className="block text-sm font-medium">Task status<select name="taskStatus" className={field} value={taskForm.status} onChange={event => setTaskForm(current => ({ ...current, status: event.target.value as CrmTaskStatus }))}>{STATUSES.tasks.map(value => <option key={value} value={value}>{friendly(value)}</option>)}</select></label> : null}
                {taskForm.sourceType ? <p className="text-xs text-muted-foreground">Linked source: {taskForm.sourceType} {taskForm.sourceId}</p> : null}
              </>}
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={saving} onClick={() => setEditor(null)}>Cancel</button>{uncertain ? <button type="button" className={button} onClick={() => { setEditor(null); setUncertain(false); void loadIndex(view, 1, search, status); if (detailKey) void openContact(detailKey) }}>Close & check current records</button> : <button type="submit" className={primaryButton} disabled={saving || (editor?.kind === 'task' && (!taskForm.ownerId || !taskForm.contactKey))}>{saving ? 'Saving…' : editor?.kind === 'contact' ? 'Create contact' : editor?.existing ? 'Save task changes' : 'Create follow-up'}</button>}</div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
