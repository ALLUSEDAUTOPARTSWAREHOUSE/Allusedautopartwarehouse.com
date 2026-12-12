'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Plus, RefreshCw, Search, ClipboardList, Phone, ArrowUpRight, X } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CRM_CALL_DISPOSITIONS, CRM_SCHEDULE_LABELS, CRM_TASK_HISTORY_LABELS, type CrmCallDisposition } from '@/lib/crm-activity-options'
import { justCallDialerUrl } from '@/lib/justcall-dialer'
import type { CrmContact, CrmContactDetail, CrmJustCallCall, CrmJustCallSyncResult, CrmLead, CrmOrder, CrmSnapshot, CrmTask, CrmTaskStatus, CrmView } from '@/lib/crm-policy'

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
const cellAction = 'block w-full rounded px-1 py-1 text-left text-primary underline decoration-primary/30 underline-offset-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50'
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
function SourceLink({ url, children, label, readOnly }: { url: string | null; children: React.ReactNode; label?: string; readOnly?: string }) {
  const href = sourceLink(url)
  return href ? <Link href={href} aria-label={label} title={readOnly} className={`${cellAction} inline-flex items-center gap-1`}>{children}<ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />{readOnly ? <span className="sr-only">{readOnly}</span> : null}</Link> : <details><summary className={cellAction}>{children}</summary><p className="mt-1 text-xs text-muted-foreground">The exact source link is unavailable. This recorded value is read-only until its source can be verified.</p></details>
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
type ContactField = 'name' | 'email' | 'phone' | 'company' | 'source' | 'owner' | 'orders' | 'leads' | 'paidTotal' | 'lastActivity'
type ContactEditableField = 'name' | 'email' | 'phone' | 'company'
type ManualContact = NonNullable<CrmContact['manualValues']>
type TaskField = 'title' | 'taskStatus' | 'ownerId' | 'dueAt' | 'audit'
type Editor = { kind: 'contact'; existing: ManualContact | null; field: ContactEditableField } | { kind: 'task'; existing: CrmTask | null; field: TaskField }
const CONTACT_LABELS: Record<ContactField, string> = { name: 'Customer name', email: 'Email', phone: 'Phone', company: 'Company', source: 'Contact source', owner: 'CRM owner', orders: 'Source orders', leads: 'Source leads', paidTotal: 'Paid-order total', lastActivity: 'Last activity' }
function isEditableContactField(value: ContactField): value is ContactEditableField { return ['name', 'email', 'phone', 'company'].includes(value) }
function validManual(value: unknown): value is ManualContact {
  if (!value || typeof value !== 'object') return false
  const item = value as ManualContact
  return typeof item.id === 'string' && /^[a-f0-9-]{36}$/i.test(item.id) && typeof item.name === 'string'
    && ['email', 'phone', 'company'].every(key => typeof item[key as keyof ManualContact] === 'string' || item[key as keyof ManualContact] === null)
    && typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt))
}
function validTask(value: unknown): value is CrmTask {
  if (!value || typeof value !== 'object') return false
  const item = value as CrmTask
  return typeof item.id === 'string' && typeof item.contactKey === 'string' && typeof item.title === 'string' && typeof item.ownerId === 'string'
    && ['open', 'in_progress', 'completed', 'cancelled'].includes(item.status)
    && ['createdAt', 'updatedAt'].every(key => typeof item[key as keyof CrmTask] === 'string' && Number.isFinite(Date.parse(String(item[key as keyof CrmTask]))))
    && ['dueAt', 'completedAt'].every(key => item[key as keyof CrmTask] === null || (typeof item[key as keyof CrmTask] === 'string' && Number.isFinite(Date.parse(String(item[key as keyof CrmTask])))))
}
type SchedulePreset = keyof typeof CRM_SCHEDULE_LABELS
type CallForm = { disposition: CrmCallDisposition; note: string; preset: SchedulePreset | ''; timezone: string; localDateTime: string; ownerId: string }
const SNOOZE_PRESETS: SchedulePreset[] = ['m15', 'm30', 'm60', 'm120', 'tomorrow']
function browserTimeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }
// The browser's own zone first, then the zones customers and staff most often use.
function timeZones(current: string) {
  return [...new Set([browserTimeZone(), current, 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'Asia/Kolkata', 'UTC'].filter(Boolean))]
}
const emptyCall = (ownerId = ''): CallForm => ({ disposition: 'answered', note: '', preset: '', timezone: browserTimeZone(), localDateTime: '', ownerId })
function duration(seconds: number | null) {
  if (seconds === null) return ''
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}
function justCallTitle(item: CrmJustCallCall) {
  return ['JustCall', item.direction === 'incoming' ? 'Incoming call' : item.direction === 'outgoing' ? 'Outgoing call' : 'Call', item.callType].filter(Boolean).join(' · ')
}
type TimelineEntry = { id: string; at: string; title: string; detail: string; actor: string }
function activityTimeline(detail: CrmContactDetail): TimelineEntry[] {
  const titles = new Map(detail.tasks.map(task => [task.id, task.title]))
  const entries: TimelineEntry[] = [
    ...(detail.calls ?? []).map(call => ({ id: `call-${call.id}`, at: call.createdAt, title: `Call · ${call.dispositionLabel}`, detail: call.note, actor: call.actorName })),
    ...(detail.taskHistory ?? []).map(entry => ({
      id: `task-${entry.id}`, at: entry.createdAt, title: CRM_TASK_HISTORY_LABELS[entry.action] ?? 'Follow-up changed', actor: entry.actorName,
      detail: [titles.get(entry.taskId), entry.action === 'snoozed' || entry.action === 'rescheduled' ? `${when(entry.fromDueAt)} → ${when(entry.toDueAt)}` : entry.toDueAt && entry.action === 'created' ? `Due ${when(entry.toDueAt)}` : '', entry.timezone ? `(${entry.timezone})` : ''].filter(Boolean).join(' '),
    })),
    ...(detail.tagHistory ?? []).map(entry => ({ id: `tag-${entry.id}`, at: entry.createdAt, title: entry.action === 'added' ? `Tag added · ${entry.tagLabel}` : `Tag removed · ${entry.tagLabel}`, detail: '', actor: entry.actorName })),
    ...(detail.justcall?.calls ?? []).filter(item => item.calledAt).map(item => ({ id: `justcall-${item.id}`, at: item.calledAt!, title: justCallTitle(item), detail: [item.disposition, duration(item.durationSeconds)].filter(Boolean).join(' · '), actor: item.agentName ?? 'JustCall' })),
  ]
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id))
}
type TaskForm = { contactKey: string; title: string; ownerId: string; dueAt: string; status: CrmTaskStatus; sourceType: 'order' | 'quote' | ''; sourceId: string }
const emptyTask: TaskForm = { contactKey: '', title: '', ownerId: '', dueAt: '', status: 'open', sourceType: '', sourceId: '' }

export function CrmClient({ initialQuery }: { initialQuery?: string } = {}) {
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
  const [detailContext, setDetailContext] = useState<ContactField>('source')
  const [deepLinkError, setDeepLinkError] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [note, setNote] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [tagLabel, setTagLabel] = useState('')
  const [callForm, setCallForm] = useState<CallForm>(() => emptyCall())
  const [snoozeChoice, setSnoozeChoice] = useState<Record<string, SchedulePreset>>({})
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
  const uncertainRef = useRef(false)
  const scopeRef = useRef('operational')
  const tagFilterRef = useRef('')
  const editorFormRef = useRef<HTMLFormElement | null>(null)
  function markUncertain(value: boolean) { uncertainRef.current = value; setUncertain(value) }

  const loadIndex = useCallback(async (nextView: CrmView, page = 1, query = '', nextStatus = '', signal?: AbortSignal) => {
    const sequence = ++readSequence.current
    setLoading(true); setLoadError('')
    try {
      const params = new URLSearchParams({ view: nextView, page: String(page), pageSize: '25', search: query, scope: scopeRef.current, ...(nextStatus ? { status: nextStatus } : {}), ...(nextView === 'contacts' && tagFilterRef.current ? { tag: tagFilterRef.current } : {}) })
      const data = await request(`/api/admin/crm?${params}`, { signal })
      if (!validSnapshot(data, nextView)) throw new Error('The CRM response is incomplete; records and totals could not be verified.')
      if (sequence === readSequence.current && !signal?.aborted) { setSnapshot(data); return true }
    } catch (error) {
      if (sequence === readSequence.current && !signal?.aborted) setLoadError(error instanceof Error ? error.message : 'CRM records are unavailable.')
    } finally {
      if (sequence === readSequence.current && !signal?.aborted) setLoading(false)
    }
    return false
  }, [])

  const openContact = useCallback(async (key: string, context: ContactField = 'source', edit = false, signal?: AbortSignal) => {
    const sequence = ++detailSequence.current
    setDetailKey(key); setDetailContext(context); setDetail(null); setDetailError(''); setNote(''); setTagLabel(''); setSnoozeChoice({}); setSaveError('')
    try {
      const data = await request(`/api/admin/crm/contacts/${encodeURIComponent(key)}?scope=${scopeRef.current}`, { signal })
      if (data.requestedKey !== key || data.resolution?.requestedKey !== key || data.resolution?.canonicalKey !== data.contact?.key || data.resolution?.alias !== (key !== data.contact?.key) || data.resolution?.reason !== (key === data.contact?.key ? 'source_key' : 'current_unique_alias') || !['leads', 'orders', 'tasks', 'notes'].every(name => Array.isArray(data[name])) || !data.limits || !data.truncated) throw new Error('The contact record could not be verified.')
      if (sequence === detailSequence.current && !signal?.aborted) {
        setDetail(data); setOwnerId(data.contact.ownerId ?? ''); setCallForm(emptyCall(data.contact.ownerId ?? ''))
        if (edit && isEditableContactField(context) && validManual(data.contact.manualValues) && !uncertainRef.current && !saveInFlight.current) {
          const manual = data.contact.manualValues
          setContactForm({ name: manual.name, email: manual.email ?? '', phone: manual.phone ?? '', company: manual.company ?? '' })
          setEditor({ kind: 'contact', existing: manual, field: context })
        }
        return true
      }
    } catch (error) {
      if (sequence === detailSequence.current && !signal?.aborted) setDetailError(error instanceof Error ? error.message : 'Contact details are unavailable.')
    }
    return false
  }, [])

  function changeView(nextView: CrmView, nextStatus = '') {
    setView(nextView); setStatus(nextStatus); setSearch('')
    void loadIndex(nextView, 1, '', nextStatus)
  }
  function changeTagFilter(nextTag: string) {
    tagFilterRef.current = nextTag; setTagFilter(nextTag)
    void loadIndex('contacts', 1, search, status)
  }
  function logCall(contactKey: string) {
    if (callForm.disposition === 'callback' && !callForm.preset) { setSaveError('Choose when to call back for a callback request.'); return }
    if (callForm.preset === 'custom' && !callForm.localDateTime) { setSaveError('Choose the callback date and time.'); return }
    if (callForm.preset && !callForm.ownerId) { setSaveError('Choose who will make the callback.'); return }
    const callback = callForm.preset ? { schedule: { preset: callForm.preset, timezone: callForm.timezone, ...(callForm.preset === 'custom' ? { localDateTime: callForm.localDateTime } : {}) }, ownerId: callForm.ownerId } : null
    void save({ action: 'log_call', call: { contactKey, disposition: callForm.disposition, note: callForm.note, callback } })
  }
  function changeScope(nextScope: string) {
    if (!['operational', 'test', 'unreviewed', 'all'].includes(nextScope)) return
    scopeRef.current = nextScope; setScope(nextScope); setSnapshot(null)
    ++detailSequence.current; setDetailKey(null); setDetail(null); setDetailError(''); setContactMatches([])
    void loadIndex(view, 1, search, status)
  }
  function openCreateContact() {
    if (saveInFlight.current || uncertainRef.current) return
    setContactForm({ name: '', email: '', phone: '', company: '' }); setSaveError(''); setEditor({ kind: 'contact', existing: null, field: 'name' })
  }
  function openManualContact(field: ContactEditableField = 'name') {
    const manual = detail?.contact.manualValues
    if (!validManual(manual) || saveInFlight.current || uncertainRef.current) return
    setContactForm({ name: manual.name, email: manual.email ?? '', phone: manual.phone ?? '', company: manual.company ?? '' })
    setSaveError(''); setEditor({ kind: 'contact', existing: manual, field })
  }
  const openTask = useCallback((existing: CrmTask | null = null, contact?: CrmContact, source?: { type: 'quote' | 'order'; id: string }, field: TaskField = 'title') => {
    if (saveInFlight.current || uncertainRef.current) return
    setTaskForm(existing ? { contactKey: existing.contactKey, title: existing.title, ownerId: existing.ownerId, dueAt: localDate(existing.dueAt), status: existing.status, sourceType: existing.sourceType ?? '', sourceId: existing.sourceId ?? '' }
      : { ...emptyTask, contactKey: contact?.key ?? '', ownerId: contact?.ownerId ?? '', sourceType: source?.type ?? '', sourceId: source?.id ?? '' })
    setContactMatches(contact ? [contact] : []); setContactSearch(''); setSaveError(''); setEditor({ kind: 'task', existing, field })
  }, [])
  const openExactTask = useCallback(async (id: string, signal?: AbortSignal) => {
    setDeepLinkError('')
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) { setDeepLinkError('The linked task ID is invalid. Choose a task from the verified index.'); return }
    try {
      const data = await request(`/api/admin/crm/tasks/${encodeURIComponent(id)}?scope=${scopeRef.current}`, { signal })
      if (!validTask(data.task) || data.task.id.toLowerCase() !== id.toLowerCase() || data.scope !== scopeRef.current || typeof data.checkedAt !== 'string') throw new Error('The exact linked task could not be verified. No other task was opened.')
      if (!signal?.aborted) openTask(data.task)
    } catch (error) { if (!signal?.aborted) setDeepLinkError(error instanceof Error ? error.message : 'The linked task is unavailable in this record scope.') }
  }, [openTask])
  useEffect(() => {
    const controller = new AbortController(), params = new URLSearchParams(initialQuery ?? (typeof window === 'undefined' ? '' : window.location.search))
    setDeepLinkError(''); setEditor(null); setDetailKey(null); setDetail(null)
    const requestedScope = params.get('scope'), nextScope = requestedScope && ['operational', 'test', 'unreviewed', 'all'].includes(requestedScope) ? requestedScope : 'operational'
    scopeRef.current = nextScope; setScope(nextScope)
    const contactKey = params.get('contactKey'), taskId = params.get('taskId'), initialView = taskId && !contactKey ? 'tasks' : 'contacts'
    setView(initialView)
    void loadIndex(initialView, 1, '', '', controller.signal)
    if (contactKey) {
      if (/^(?:(?:email|phone):[a-f0-9]{32}|order:[A-Za-z0-9_-]{1,64}|quote:[0-9]+|manual:[a-f0-9-]{36})$/.test(contactKey)) void openContact(contactKey, 'source', false, controller.signal)
      else setDeepLinkError('The linked contact key is invalid. Choose a contact from the verified index.')
    } else if (taskId) void openExactTask(taskId, controller.signal)
    return () => controller.abort()
  }, [initialQuery, loadIndex, openContact, openExactTask])
  async function recoverCurrentRecords() {
    if (saveInFlight.current) return
    setEditor(null)
    const indexReady = await loadIndex(view, 1, search, status)
    const detailReady = detailKey ? await openContact(detailKey, detailContext) : true
    if (indexReady && detailReady) { markUncertain(false); setSaveError(''); setNotice('Current records reloaded. Review the saved result before starting another action.') }
  }
  async function findContacts() {
    setSearchingContacts(true); setSaveError('')
    try {
      const data = await request(`/api/admin/crm?${new URLSearchParams({ view: 'contacts', search: contactSearch, page: '1', pageSize: '25', scope: scopeRef.current })}`)
      if (!validSnapshot(data, 'contacts')) throw new Error('Contact search returned an invalid result.')
      setContactMatches(data.items as CrmContact[])
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Contact search failed.') } finally { setSearchingContacts(false) }
  }
  // Syncing only reads JustCall and saves by JustCall's call ID, so repeating it is safe and does not lock the workspace.
  async function syncJustCall(contactKey: string) {
    if (saveInFlight.current || uncertainRef.current) return
    saveInFlight.current = true; setSaving(true); setSaveError(''); setNotice('')
    try {
      const data = await request(`/api/admin/crm/contacts/${encodeURIComponent(contactKey)}/justcall`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope }) }) as CrmJustCallSyncResult
      if (data.success !== true || !Array.isArray(data.justcall?.calls) || typeof data.saved !== 'number') throw new Error('The JustCall sync response could not be verified. Reopen the contact to see the saved calls.')
      setDetail(currentDetail => currentDetail && (currentDetail.contact.key === data.contactKey || currentDetail.requestedKey === contactKey) ? { ...currentDetail, justcall: data.justcall } : currentDetail)
      setNotice(`${data.saved} JustCall call${data.saved === 1 ? '' : 's'} matched this contact (${data.added} new).${data.unmatched ? ` ${data.unmatched} returned for a different number ${data.unmatched === 1 ? 'was' : 'were'} not saved.` : ''}${data.complete ? '' : ' Only the most recent calls were read; sync again later for older ones.'} Nothing was dialled.`)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'JustCall sync failed.')
    } finally { saveInFlight.current = false; setSaving(false) }
  }
  async function save(action: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST') {
    if (saveInFlight.current || uncertainRef.current) return false
    saveInFlight.current = true; setSaving(true); setSaveError(''); setNotice('')
    try {
      const data = await request('/api/admin/crm', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
      const expected = action.action === 'create_contact' || action.action === 'update_contact' ? 'contact' : action.action === 'add_note' ? 'note' : action.action === 'assign_contact' ? 'assignment' : action.action === 'add_tag' || action.action === 'remove_tag' ? 'tag' : action.action === 'log_call' ? 'call' : 'task'
      if (data.success !== true || !data[expected]) throw new CrmRequestError('The save response could not be verified. Check the current record before repeating this action.', true)
      if (action.action === 'update_contact' && (!validManual(data.manual) || data.manual.id !== action.id || data.contact.manualValues?.id !== action.id || data.sourceRecordsChanged !== false || data.rekeyed !== false)) throw new CrmRequestError('The manual contact save could not be verified. Read the exact contact before repeating this change.', true)
      setNotice(action.action === 'add_tag' ? 'Tag added to this contact.' : action.action === 'remove_tag' ? 'Tag removed from this contact.' : action.action === 'log_call' ? `Call outcome saved${data.task ? ' and a callback follow-up created' : ''}. Nothing was sent to the customer.` : action.action === 'snooze_task' ? 'Follow-up snoozed.' : action.action === 'add_note' ? 'Contact note saved.' : action.action === 'assign_contact' ? 'CRM contact owner saved. Source order and lead assignments are unchanged.' : action.action === 'update_contact' ? 'Manual contact details saved. Source orders, leads and the contact key are unchanged.' : action.action === 'create_contact' ? 'Contact saved in the CRM.' : 'Follow-up task saved.')
      setEditor(null); setNote('')
      await loadIndex(view, 1, search, status)
      if ((action.action === 'create_contact' || action.action === 'update_contact') && typeof data.contact.key === 'string') await openContact(data.contact.key)
      else if (detailKey) await openContact(detailKey)
      return true
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The save failed.')
      if (error instanceof CrmRequestError && error.uncertain) markUncertain(true)
      return false
    } finally { saveInFlight.current = false; setSaving(false) }
  }
  async function submitEditor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editor?.kind === 'contact') {
      if (!contactForm.email.trim() && contactForm.phone.replace(/\D/g, '').length < 7) { setSaveError('Enter a valid email or phone number for this contact.'); return }
      if (editor.existing) {
        const existing = editor.existing
        const patch = Object.fromEntries(Object.entries(contactForm).filter(([name, value]) => value !== (existing[name as ContactEditableField] ?? '')))
        if (!Object.keys(patch).length) { setEditor(null); setNotice('No manual contact changes were made.'); return }
        await save({ action: 'update_contact', id: existing.id, expectedUpdatedAt: existing.updatedAt, patch }, 'PATCH')
      } else await save({ action: 'create_contact', contact: contactForm })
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
  const disabled = saving || uncertain || loading || !snapshot || Boolean(loadError)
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
      {deepLinkError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{deepLinkError}</p> : null}
      {uncertain ? <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm"><p>A previous save is not confirmed. New saves remain blocked until the current records can be read successfully.</p><button type="button" className={`${button} mt-2`} disabled={saving || loading} onClick={() => void recoverCurrentRecords()}>Check current records</button></div> : null}
      {loadError ? <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><p>{loadError}</p><p className="mt-1">{snapshot ? 'Any visible totals are from the previous verified read.' : 'No CRM totals or empty records could be confirmed.'}</p><button type="button" className={`${button} mt-3`} onClick={() => void loadIndex(view, 1, search, status)}>Retry CRM read</button></div> : null}
      {snapshot ? <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[['Contacts', snapshot.summary.contacts], ['Source leads', snapshot.summary.leads], ['Source orders', snapshot.summary.orders], ['Open follow-ups', snapshot.summary.openTasks], ['Overdue follow-ups', snapshot.summary.overdueTasks]].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{Number(value).toLocaleString()}</p></div>)}</div>
        <p className="text-xs leading-5 text-muted-foreground">Checked {when(snapshot.checkedAt)}. {snapshot.note}</p>
        <section aria-labelledby="crm-pipeline" className="rounded-xl border border-border bg-card p-4"><h2 id="crm-pipeline" className="text-sm font-semibold">Lead pipeline · source status</h2><div className="mt-3 flex flex-wrap gap-2">{snapshot.pipeline.map(stage => <button type="button" key={stage.status} className={button} onClick={() => changeView('leads', stage.status)}><span className="capitalize">{friendly(stage.status)}</span><span className="rounded bg-muted px-2 py-0.5 text-xs tabular-nums">{stage.count}</span></button>)}</div><p className="mt-3 text-xs text-muted-foreground">Open a source lead to update its saved status. CRM ownership and follow-up tasks do not reassign source orders or leads.</p></section>
      </> : null}
      <div className="flex flex-wrap items-center justify-between gap-3"><div role="group" aria-label="CRM record view" className="flex flex-wrap gap-2">{VIEWS.map(item => <button type="button" key={item.key} aria-pressed={view === item.key} className={`${button} ${view === item.key ? 'border-primary bg-primary/10 text-primary' : ''}`} onClick={() => changeView(item.key)}>{item.label}</button>)}</div><Link href="/admin/communications" className="inline-flex items-center gap-2 text-sm text-primary underline"><Phone className="size-4" aria-hidden="true" />Phone & email indexes</Link></div>
      <form aria-label="Search CRM records" className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void loadIndex(view, 1, search, status) }}><label className="text-xs font-medium">Record scope<select name="recordScope" className={field} value={scope} disabled={saving || uncertain} onChange={event => changeScope(event.target.value)}><option value="operational">Operational · exclude confirmed tests</option><option value="test">Confirmed tests</option><option value="unreviewed">Classification not reviewed</option><option value="all">All records</option></select></label><label className="min-w-56 flex-1 text-xs font-medium">Search this record index<input className={field} maxLength={160} value={search} onChange={event => setSearch(event.target.value)} placeholder="Customer, email, reference, or task…" /></label>{view === 'contacts' && (snapshot?.tags?.length || tagFilter) ? <label className="text-xs font-medium">Tag<select name="tagFilter" className={field} value={tagFilter} disabled={loading} onChange={event => changeTagFilter(event.target.value)}><option value="">All contacts</option>{(snapshot?.tags ?? []).map(item => <option key={item.id} value={item.id}>{item.label} ({item.contacts})</option>)}</select></label> : null}{STATUSES[view].length ? <label className="text-xs font-medium">Status<select className={field} value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{STATUSES[view].map(value => <option key={value} value={value}>{friendly(value)}</option>)}</select></label> : null}<button type="submit" className={button} disabled={loading}><Search className="size-4" aria-hidden="true" />Search</button><button type="button" className={button} disabled={loading} onClick={() => void loadIndex(view, current?.pagination.page ?? 1, search, status)}><RefreshCw className="size-4" aria-hidden="true" />Refresh</button></form>
      {loading ? <p role="status" className="text-sm text-muted-foreground">Reading CRM records…</p> : null}
      {current && !loading && !loadError ? <>
        {current.items.length ? <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[1150px] text-left text-xs"><caption className="sr-only">{VIEWS.find(item => item.key === view)?.label}; all columns are available by horizontal scrolling</caption><thead className="bg-muted/40"><tr>{headers[view].map(label => <th key={label} scope="col" className={`${cell} font-semibold`}>{label}</th>)}</tr></thead><tbody>{current.items.map(item => {
          if (view === 'contacts') {
            const row = item as CrmContact
            const fields: [ContactField, React.ReactNode][] = [['name', row.name], ['email', row.email ?? '—'], ['phone', row.phone ?? '—'], ['company', row.company ?? '—'], ['source', row.origin === 'mixed' ? 'Manual & source records' : row.manual ? 'CRM contact' : 'Source customer records'], ['owner', row.ownerName ?? 'Unassigned'], ['orders', row.ordersCount], ['leads', row.leadsCount], ['paidTotal', money(row.paidTotal)], ['lastActivity', when(row.lastActivity)]]
            return <tr key={row.key}>{fields.map(([context, value], index) => {
              const Tag = index === 0 ? 'th' : 'td'
              const readOnly = ['orders', 'leads', 'paidTotal', 'lastActivity', 'source'].includes(context)
              return <Tag key={context} scope={index === 0 ? 'row' : undefined} className={`${cell} ${context === 'email' ? 'break-all' : ''}`}><button type="button" className={cellAction} aria-label={`${isEditableContactField(context) && row.manualValues ? 'Edit' : 'Review'} ${CONTACT_LABELS[context].toLowerCase()} for ${row.name}`} title={readOnly ? 'Calculated or source-owned value. Open the contact to review its exact records; this value is read-only.' : undefined} onClick={() => void openContact(row.key, context, isEditableContactField(context))}>{value}</button></Tag>
            })}</tr>
          }
          if (view === 'leads') {
            const row = item as CrmLead
            return <tr key={row.id}>{[[row.reference, 'Lead reference'], [row.part, 'Requested part'], [friendly(row.status), 'Source status'], [money(row.quoteAmount), 'Quote amount'], [when(row.createdAt), 'Created'], [when(row.updatedAt), 'Updated']].map(([value, label], index) => {
              const Tag = index === 0 ? 'th' : 'td'
              return <Tag key={label} scope={index === 0 ? 'row' : undefined} className={cell}><SourceLink url={row.sourceUrl} label={`Open lead ${row.reference}: ${label}`} readOnly={['Lead reference', 'Created', 'Updated'].includes(label) ? 'Read-only reference or audit timestamp. Open the saved source lead to review its details.' : undefined}>{value}</SourceLink></Tag>
            })}<td className={cell}><button type="button" className={cellAction} onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}><SourceLink url={row.sourceUrl}>Open lead {row.id}</SourceLink></td></tr>
          }
          if (view === 'orders') {
            const row = item as CrmOrder
            return <tr key={row.id}>{[[row.orderNumber, 'Order number'], [friendly(row.status), 'Source status'], [money(row.totalAmount), 'Order amount'], [when(row.createdAt), 'Created'], [when(row.updatedAt), 'Updated']].map(([value, label], index) => {
              const Tag = index === 0 ? 'th' : 'td'
              return <Tag key={label} scope={index === 0 ? 'row' : undefined} className={cell}><SourceLink url={row.sourceUrl} label={`Open order ${row.orderNumber}: ${label}`} readOnly={['Order number', 'Order amount', 'Created', 'Updated'].includes(label) ? 'Read-only recorded reference, amount or audit timestamp. Open the exact order for its supported actions and evidence.' : undefined}>{value}</SourceLink></Tag>
            })}<td className={cell}><button type="button" className={cellAction} onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}><SourceLink url={row.sourceUrl}>Open order</SourceLink></td></tr>
          }
          const row = item as CrmTask
          const fields: [TaskField, string, string][] = [['title', row.title, 'Task'], ['taskStatus', friendly(row.status), 'Status'], ['ownerId', row.ownerName ?? 'Owner unavailable', 'Owner'], ['dueAt', when(row.dueAt), 'Due time'], ['audit', when(row.updatedAt), 'Updated'], ['audit', when(row.completedAt), 'Completed']]
          return <tr key={row.id}>{fields.map(([focus, value, label], index) => { const Tag = index === 0 ? 'th' : 'td'; return <Tag key={label} scope={index === 0 ? 'row' : undefined} className={cell}><button type="button" className={cellAction} aria-label={`${focus === 'audit' ? 'Review' : 'Edit'} ${label.toLowerCase()} for ${row.title}`} title={focus === 'audit' ? 'Read-only server timestamps; open the task to review its saved history.' : undefined} disabled={saving || uncertain} onClick={() => openTask(row, undefined, undefined, focus)}>{value}</button></Tag> })}<td className={cell}><button type="button" className={cellAction} onClick={() => void openContact(row.contactKey)}>Open contact</button></td><td className={cell}>{row.sourceUrl ? <SourceLink url={row.sourceUrl}>{row.sourceType} {row.sourceId}</SourceLink> : <button type="button" className={cellAction} disabled={saving || uncertain} onClick={() => openTask(row, undefined, undefined, 'audit')}>Contact follow-up</button>}</td></tr>
        })}</tbody></table></div> : <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No matching {VIEWS.find(item => item.key === view)?.label.toLowerCase()} were returned for this search.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"><p>{current.pagination.total.toLocaleString()} matching records · Page {current.pagination.page} · {current.pagination.pageSize} per page</p><div className="flex gap-2"><button type="button" className={button} disabled={current.pagination.page <= 1} onClick={() => void loadIndex(view, current.pagination.page - 1, search, status)}>Previous</button><button type="button" className={button} disabled={!current.pagination.hasMore} onClick={() => void loadIndex(view, current.pagination.page + 1, search, status)}>Next</button></div></div>
      </> : null}

      <Dialog open={Boolean(detailKey) && !editor} onOpenChange={open => { if (!open && !saving) { ++detailSequence.current; setDetailKey(null) } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" showCloseButton={!saving}>
          <DialogHeader><DialogTitle>{detail?.contact.name ?? 'Customer contact'}</DialogTitle><DialogDescription>Linked source records, CRM ownership, tags, call outcomes, follow-up tasks, dated notes and activity history.</DialogDescription></DialogHeader>
          {detailError ? <p role="alert" className="text-sm text-destructive">{detailError}</p> : !detail ? <p role="status" className="text-sm text-muted-foreground">Loading this contact…</p> : <div className="space-y-5">
            <p className="rounded-lg border border-border bg-muted/20 p-3 text-sm"><strong>{CONTACT_LABELS[detailContext]}</strong>. {['paidTotal', 'orders', 'leads', 'lastActivity', 'source'].includes(detailContext) ? 'Counts, paid-order totals, source identity and activity timestamps are read-only evidence calculated from saved records. Review the linked leads, orders and tasks below.' : detail.contact.manualValues ? 'Manual contact fields can be edited explicitly. Values on source orders and leads remain unchanged.' : 'This identity comes from source customer records. Open the exact lead or order below to review its supported changes. CRM ownership, notes and follow-ups remain available.'}</p>
            <dl className="grid gap-3 rounded-lg bg-muted/30 p-4 text-sm sm:grid-cols-2">{([['email', detail.contact.email], ['phone', detail.contact.phone], ['company', detail.contact.company], ['paidTotal', money(detail.contact.paidTotal)]] as [ContactField, string | null][]).map(([context, value]) => <div key={context}><dt className="text-xs text-muted-foreground">{CONTACT_LABELS[context]}{context === 'paidTotal' ? ' (USD)' : ''}</dt><dd className="mt-1 break-all font-medium"><button type="button" className={cellAction} disabled={saving || uncertain} onClick={() => { setDetailContext(context); if (isEditableContactField(context) && detail.contact.manualValues) openManualContact(context) }}>{value ?? '—'}</button></dd></div>)}</dl>
            {validManual(detail.contact.manualValues) ? <div className="rounded-lg border border-border p-3"><p className="text-xs leading-5 text-muted-foreground">{detail.contact.origin === 'mixed' ? 'This contact also groups source customer records. The editor uses only the separately saved manual profile; source-derived fallback values are not copied into it.' : 'A separately saved manual profile is available for editing.'} Identity keys, source counts and audit dates remain read-only.</p><button type="button" className={`${button} mt-3`} disabled={saving || uncertain} onClick={() => openManualContact()}>Edit manual contact</button></div> : <p className="text-xs text-muted-foreground">Source-derived customer identity has no editable manual profile. Use the exact source links below.</p>}
            <p className="break-all text-xs text-muted-foreground">Read-only contact key: {detail.contact.key}</p>
            <p className="text-xs text-muted-foreground">Checked {when(detail.checkedAt)}. Paid-order totals reflect recorded paid, shipped and delivered orders; they are not reconciled revenue.</p>
            {saveError ? <p role="alert" className="rounded border border-destructive/30 p-3 text-sm text-destructive">{saveError}</p> : null}
            {uncertain ? <button type="button" className={button} onClick={() => void recoverCurrentRecords()}>Reload contact before another save</button> : null}
            <form aria-label="Assign CRM contact owner" className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void save({ action: 'assign_contact', assignment: { contactKey: detail.contact.key, ownerId: ownerId || null } }) }}><label className="min-w-52 flex-1 text-sm font-medium">CRM contact owner<select className={field} value={ownerId} disabled={saving || uncertain} onChange={event => setOwnerId(event.target.value)}><option value="">Unassigned</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name} · {friendly(owner.role)}</option>)}</select></label><button type="submit" className={button} disabled={saving || uncertain}>Save CRM owner</button></form>
            <section aria-labelledby="crm-contact-tags"><h3 id="crm-contact-tags" className="font-semibold">Tags</h3>
              {detail.tags?.length ? <ul className="mt-2 flex flex-wrap gap-2">{detail.tags.map(item => <li key={item.id}><Badge variant="secondary" className="gap-1 pr-1">{item.label}<Button type="button" variant="ghost" size="icon-sm" className="size-5" aria-label={`Remove tag ${item.label}`} disabled={saving || uncertain} onClick={() => void save({ action: 'remove_tag', tag: { contactKey: detail.contact.key, tagId: item.id } })}><X className="size-3" aria-hidden="true" /></Button></Badge></li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No tags on this contact yet.</p>}
              <form aria-label="Add CRM contact tag" className="mt-3 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); if (tagLabel.trim()) void save({ action: 'add_tag', tag: { contactKey: detail.contact.key, label: tagLabel } }) }}><Input name="tagLabel" aria-label="Tag name" className="h-8 max-w-60" list="crm-tag-options" maxLength={40} placeholder="Add or reuse a tag" value={tagLabel} disabled={saving || uncertain} onChange={event => setTagLabel(event.target.value)} /><datalist id="crm-tag-options">{(snapshot?.tags ?? []).map(item => <option key={item.id} value={item.label} />)}</datalist><Button type="submit" variant="outline" size="sm" disabled={saving || uncertain || !tagLabel.trim()}>Add tag</Button></form>
            </section>
            <section aria-labelledby="crm-justcall"><h3 id="crm-justcall" className="font-semibold">JustCall</h3><p className="mt-1 text-xs text-muted-foreground">Call opens your JustCall dialer with this number filled in; you place the call there. Sync copies this contact's recent JustCall calls (JustCall keeps about three months) into the CRM.</p>
              {(() => {
                const dialer = justCallDialerUrl(detail.contact.phone), history = detail.justcall
                return <>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {dialer ? <a className={button} href={dialer} target="_blank" rel="noopener noreferrer">Call in JustCall</a> : <p className="text-sm text-muted-foreground">No full phone number to call.</p>}
                    <Button type="button" variant="outline" size="sm" disabled={saving || uncertain || !history?.configured || !history.available} onClick={() => void syncJustCall(detail.contact.key)}>Sync JustCall calls</Button>
                  </div>
                  {history && !history.configured ? <p className="mt-2 text-xs text-muted-foreground">The JustCall API is not connected. Add JUSTCALL_API_KEY and JUSTCALL_API_SECRET to the deployment settings to sync call history.</p> : null}
                  {history && !history.available ? <p className="mt-2 text-xs text-muted-foreground">JustCall call storage is not set up yet. Run the migrate:crm-justcall database migration.</p> : null}
                  {history?.calls.length ? <ul aria-label="JustCall calls" className="mt-3 divide-y divide-border rounded-lg border border-border">{history.calls.slice(0, 20).map(item => <li key={item.id} className="p-3 text-sm"><p className="font-medium">{justCallTitle(item)}</p><p className="mt-0.5 text-xs">{[item.disposition, duration(item.durationSeconds), item.agentName].filter(Boolean).join(' · ') || 'No outcome recorded in JustCall'}</p><p className="mt-0.5 text-xs text-muted-foreground">{when(item.calledAt)} · JustCall call {item.id}</p></li>)}</ul> : history?.available ? <p className="mt-3 text-sm text-muted-foreground">No JustCall calls saved for this contact yet.</p> : null}
                  {history?.lastSyncedAt ? <p className="mt-2 text-xs text-muted-foreground">Last synced {when(history.lastSyncedAt)}{history.calls.length > 20 ? ` · showing the latest 20 of ${history.calls.length}` : ''}.</p> : null}
                </>
              })()}
            </section>
            <section aria-labelledby="crm-log-call"><h3 id="crm-log-call" className="font-semibold">Log a call</h3><p className="mt-1 text-xs text-muted-foreground">Record the outcome of a call made outside the portal. This does not dial or message the customer.</p>
              <form aria-label="Log CRM call" className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); logCall(detail.contact.key) }}>
                <fieldset disabled={saving || uncertain} className="space-y-3 disabled:opacity-60"><legend className="sr-only">Call outcome and callback</legend>
                  <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Outcome<select name="callDisposition" className={field} value={callForm.disposition} onChange={event => { const value = event.target.value as CrmCallDisposition; setCallForm(current => ({ ...current, disposition: value, preset: value === 'callback' && !current.preset ? 'tomorrow' : current.preset })) }}>{(Object.keys(CRM_CALL_DISPOSITIONS) as CrmCallDisposition[]).map(value => <option key={value} value={value}>{CRM_CALL_DISPOSITIONS[value]}</option>)}</select></label>
                  <label className="block text-sm font-medium">Callback<select name="callbackPreset" className={field} value={callForm.preset} onChange={event => { const value = event.target.value as SchedulePreset | ''; setCallForm(current => ({ ...current, preset: value })) }}><option value="">{callForm.disposition === 'callback' ? 'Choose when to call back' : 'No callback'}</option>{(Object.keys(CRM_SCHEDULE_LABELS) as SchedulePreset[]).map(value => <option key={value} value={value}>{CRM_SCHEDULE_LABELS[value]}</option>)}</select></label></div>
                  {callForm.preset ? <div className="grid gap-3 sm:grid-cols-2">
                    {callForm.preset === 'custom' ? <label className="block text-sm font-medium">Callback date & time<Input name="callbackLocal" type="datetime-local" className="mt-1" value={callForm.localDateTime} onChange={event => { const value = event.target.value; setCallForm(current => ({ ...current, localDateTime: value })) }} /></label> : null}
                    <label className="block text-sm font-medium">Timezone<select name="callbackTimezone" className={field} value={callForm.timezone} onChange={event => { const value = event.target.value; setCallForm(current => ({ ...current, timezone: value })) }}>{timeZones(callForm.timezone).map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}</select></label>
                    <label className="block text-sm font-medium">Callback owner<select name="callbackOwner" className={field} value={callForm.ownerId} onChange={event => { const value = event.target.value; setCallForm(current => ({ ...current, ownerId: value })) }}><option value="">Choose active sales or support staff</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name} · {friendly(owner.role)}</option>)}</select></label>
                  </div> : null}
                  <label className="block text-sm font-medium">Conversation note <span className="font-normal text-muted-foreground">(optional)</span><Textarea name="callNote" className="mt-1" rows={3} maxLength={4000} value={callForm.note} onChange={event => { const value = event.target.value; setCallForm(current => ({ ...current, note: value })) }} /></label>
                </fieldset>
                <div className="flex justify-end"><Button type="submit" disabled={saving || uncertain}><Phone className="size-4" aria-hidden="true" />Log call</Button></div>
              </form>
            </section>
            <section><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Follow-up tasks</h3><button type="button" className={button} disabled={saving || uncertain} onClick={() => openTask(null, detail.contact)}>Create linked follow-up</button></div><p className="mt-1 text-xs text-muted-foreground">Tasks organize assigned work; they do not send messages or place calls automatically.</p>{detail.tasks.length ? <ul className="mt-3 divide-y divide-border rounded-lg border border-border">{detail.tasks.map(task => <li key={task.id} className="p-3"><button type="button" className={`${cellAction} text-sm font-medium`} disabled={saving || uncertain} onClick={() => openTask(task, detail.contact)}>{task.title}<span className="mt-1 block text-xs font-normal text-muted-foreground">{friendly(task.status)} · {task.ownerName ?? 'Owner unavailable'} · Due {when(task.dueAt)}</span></button>{task.sourceUrl ? <p className="mt-1 text-xs"><SourceLink url={task.sourceUrl}>{task.sourceType} {task.sourceId}</SourceLink></p> : null}{task.status === 'open' || task.status === 'in_progress' ? <form aria-label={`Snooze ${task.title}`} className="mt-2 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void save({ action: 'snooze_task', id: task.id, expectedUpdatedAt: task.updatedAt, schedule: { preset: snoozeChoice[task.id] ?? 'm60', timezone: callForm.timezone } }, 'PATCH') }}><select name={`snooze-${task.id}`} aria-label={`Snooze length for ${task.title}`} className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={snoozeChoice[task.id] ?? 'm60'} disabled={saving || uncertain} onChange={event => { const value = event.target.value as SchedulePreset; setSnoozeChoice(current => ({ ...current, [task.id]: value })) }}>{SNOOZE_PRESETS.map(preset => <option key={preset} value={preset}>{CRM_SCHEDULE_LABELS[preset]}</option>)}</select><Button type="submit" variant="outline" size="sm" disabled={saving || uncertain}>Snooze</Button><span className="text-xs text-muted-foreground">Use Edit for an exact date.</span></form> : null}</li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No follow-up tasks returned for this contact.</p>}{detail.truncated.tasks ? <p className="mt-2 text-xs text-muted-foreground">Showing the most recent {detail.limits.tasks} tasks. Use the task index for the full searchable list.</p> : null}</section>
            <section><h3 className="font-semibold">Source leads & orders</h3><div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-border p-3"><h4 className="text-sm font-medium">Leads</h4>{detail.leads.length ? <ul className="mt-2 space-y-3">{detail.leads.map(lead => <li key={lead.id} className="text-xs"><SourceLink url={lead.sourceUrl}>{lead.reference}</SourceLink><p className="mt-1">{lead.part} · {friendly(lead.status)} · {money(lead.quoteAmount)}</p><button type="button" className="mt-1 text-primary underline" disabled={saving} onClick={() => openTask(null, detail.contact, { type: 'quote', id: lead.id })}>Create lead follow-up</button></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No linked leads returned.</p>}{detail.truncated.leads ? <p className="mt-2 text-xs text-muted-foreground">Latest {detail.limits.leads} leads shown; search the lead index for more.</p> : null}</div><div className="rounded-lg border border-border p-3"><h4 className="text-sm font-medium">Orders</h4>{detail.orders.length ? <ul className="mt-2 space-y-3">{detail.orders.map(order => <li key={order.id} className="text-xs"><SourceLink url={order.sourceUrl}>{order.orderNumber}</SourceLink><p className="mt-1">{friendly(order.status)} · {money(order.totalAmount)}</p><button type="button" className="mt-1 text-primary underline" disabled={saving} onClick={() => openTask(null, detail.contact, { type: 'order', id: order.id })}>Create order follow-up</button></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No linked orders returned.</p>}{detail.truncated.orders ? <p className="mt-2 text-xs text-muted-foreground">Latest {detail.limits.orders} orders shown; search the order index for more.</p> : null}</div></div></section>
            <section><h3 className="font-semibold">Contact notes</h3><form aria-label="Add CRM contact note" className="mt-3 space-y-2" onSubmit={event => { event.preventDefault(); void save({ action: 'add_note', note: { contactKey: detail.contact.key, body: note } }) }}><label className="block text-sm">Observed result or next step<textarea name="contactNote" className={field} value={note} rows={3} maxLength={4000} required disabled={saving || uncertain} onChange={event => setNote(event.target.value)} /></label><button type="submit" className={button} disabled={saving || uncertain || !note.trim()}>Save contact note</button></form>{detail.notes.length ? <ol className="mt-4 space-y-3">{detail.notes.map(item => <li key={item.id} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{item.authorName} · {when(item.createdAt)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.body}</p></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">No contact notes recorded.</p>}{detail.truncated.notes ? <p className="mt-2 text-xs text-muted-foreground">Showing the latest {detail.limits.notes} notes.</p> : null}</section>
            <section aria-labelledby="crm-activity-history"><h3 id="crm-activity-history" className="font-semibold">Activity history</h3><p className="mt-1 text-xs text-muted-foreground">Calls, JustCall calls, follow-up changes and tag changes, newest first.</p>
              {(() => { const entries = activityTimeline(detail); return entries.length ? <ol className="mt-3 space-y-3 border-l border-border pl-4">{entries.slice(0, 40).map(entry => <li key={entry.id} className="text-sm"><p className="font-medium">{entry.title}</p>{entry.detail ? <p className="mt-0.5 whitespace-pre-wrap text-xs">{entry.detail}</p> : null}<p className="mt-0.5 text-xs text-muted-foreground">{entry.actor} · {when(entry.at)}</p></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">No calls, follow-up changes or tag changes recorded yet.</p> })()}
            </section>
          </div>}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editor)} onOpenChange={open => { if (!open && !saving) setEditor(null) }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" showCloseButton={!saving} onOpenAutoFocus={event => { const target = editorFormRef.current?.querySelector<HTMLElement>(`[data-editor-field="${editor?.field ?? 'name'}"]`); if (target) { event.preventDefault(); target.focus() } }}>
          <DialogHeader><DialogTitle>{editor?.kind === 'contact' ? editor.existing ? 'Edit manual CRM contact' : 'Create CRM contact' : editor?.existing ? 'Edit follow-up task' : 'Create follow-up task'}</DialogTitle><DialogDescription>{editor?.kind === 'contact' ? editor.existing ? 'Edit only this saved manual profile. Source customer records and the contact key remain unchanged. Save checks the exact loaded version; Cancel discards unsaved edits.' : 'Add a real contact with an email or phone number. No message is sent.' : 'Assign an internal follow-up to an active sales or support user. Source links and audit timestamps are read-only. Save is explicit; Cancel discards unsaved edits.'}</DialogDescription></DialogHeader>
          <form ref={editorFormRef} aria-label="Save CRM contact or task" className="space-y-4" aria-busy={saving} onSubmit={submitEditor}>
            {saveError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{saveError}</p> : null}
            {editor?.existing ? <div data-editor-field="audit" tabIndex={-1} className="rounded-lg border border-border p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><p className="font-semibold">Read-only identity and saved timestamps</p><p className="mt-1 break-all">{editor.kind === 'contact' ? 'Manual contact ID' : 'Task ID'}: {editor.existing.id}</p><p className="mt-1">Updated: {when(editor.existing.updatedAt)}</p>{editor.kind === 'task' ? <><p className="mt-1">Created: {when(editor.existing.createdAt)} · Completed: {when(editor.existing.completedAt)}</p><p className="mt-1 break-all">Contact key: {editor.existing.contactKey}</p><p className="mt-1">Completion time is recorded by the server when task status changes; it cannot be edited directly.</p>{editor.existing.sourceUrl ? <SourceLink url={editor.existing.sourceUrl}>Review {editor.existing.sourceType} {editor.existing.sourceId}</SourceLink> : <p className="mt-1">This task is linked to the contact without a source lead or order.</p>}</> : <p className="mt-1">This version is checked by the server before saving. Contact counts, paid-order totals and source identity are not editable fields.</p>}</div> : null}
            <fieldset disabled={saving || uncertain} className="space-y-3 disabled:opacity-60"><legend className="sr-only">{editor?.kind === 'contact' ? 'Contact details' : 'Task details'}</legend>
              {editor?.kind === 'contact' ? <>
                <label className="block text-sm font-medium">Name<input name="name" data-editor-field="name" className={field} value={contactForm.name} maxLength={120} required onChange={event => setContactForm(current => ({ ...current, name: event.target.value }))} /></label>
                <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Email<input name="email" data-editor-field="email" type="email" className={field} value={contactForm.email} maxLength={200} onChange={event => setContactForm(current => ({ ...current, email: event.target.value }))} /></label><label className="block text-sm font-medium">Phone<input name="phone" data-editor-field="phone" type="tel" className={field} value={contactForm.phone} maxLength={40} onChange={event => setContactForm(current => ({ ...current, phone: event.target.value }))} /></label></div><p className="text-xs text-muted-foreground">Provide at least one valid email or phone number.</p>
                <label className="block text-sm font-medium">Company <span className="font-normal text-muted-foreground">(optional)</span><input name="company" data-editor-field="company" className={field} value={contactForm.company} maxLength={160} onChange={event => setContactForm(current => ({ ...current, company: event.target.value }))} /></label>
              </> : <>
                {editor?.kind === 'task' && !editor.existing ? <div className="rounded-lg border border-border p-3"><label className="block text-sm font-medium">Find a contact<input name="contactSearch" className={field} value={contactSearch} maxLength={160} placeholder="Name, email, or phone" onChange={event => setContactSearch(event.target.value)} /></label><button type="button" className={`${button} mt-2`} disabled={searchingContacts} onClick={() => void findContacts()}>{searchingContacts ? 'Searching…' : 'Find contacts'}</button><label className="mt-3 block text-sm font-medium">Contact<select name="contactKey" className={field} required value={taskForm.contactKey} onChange={event => setTaskForm(current => ({ ...current, contactKey: event.target.value, sourceType: '', sourceId: '' }))}><option value="">Choose a returned contact</option>{contactMatches.map(contact => <option key={contact.key} value={contact.key}>{contact.name} · {contact.email ?? contact.phone}</option>)}</select></label><p className="mt-2 text-xs text-muted-foreground">Search returns up to 25 matching contacts.</p></div> : <p className="rounded-lg bg-muted p-3 text-xs">This task remains attached to its original contact and source record.</p>}
                <label className="block text-sm font-medium">Follow-up task<input name="title" data-editor-field="title" className={field} value={taskForm.title} minLength={3} maxLength={200} required onChange={event => setTaskForm(current => ({ ...current, title: event.target.value }))} /></label>
                <label className="block text-sm font-medium">Assigned user<select name="ownerId" data-editor-field="ownerId" className={field} value={taskForm.ownerId} required onChange={event => setTaskForm(current => ({ ...current, ownerId: event.target.value }))}><option value="">Choose active sales or support staff</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name} · {friendly(owner.role)}</option>)}</select></label>
                {!owners.length ? <p className="text-xs text-muted-foreground">No eligible owners were returned. <Link href="/admin/team" className="text-primary underline">Create or activate a sales/support user</Link>.</p> : null}
                <label className="block text-sm font-medium">Due date & time <span className="font-normal text-muted-foreground">(local time, optional)</span><input name="dueAt" data-editor-field="dueAt" type="datetime-local" className={field} value={taskForm.dueAt} onChange={event => setTaskForm(current => ({ ...current, dueAt: event.target.value }))} /></label>
                {editor?.kind === 'task' && editor.existing ? <label className="block text-sm font-medium">Task status<select name="taskStatus" data-editor-field="taskStatus" className={field} value={taskForm.status} onChange={event => setTaskForm(current => ({ ...current, status: event.target.value as CrmTaskStatus }))}>{STATUSES.tasks.map(value => <option key={value} value={value}>{friendly(value)}</option>)}</select></label> : null}
                {taskForm.sourceType ? <p className="text-xs text-muted-foreground">Linked source: {taskForm.sourceType} {taskForm.sourceId}</p> : null}
              </>}
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={saving} onClick={() => setEditor(null)}>Cancel</button>{uncertain ? <button type="button" className={button} onClick={() => void recoverCurrentRecords()}>Close & check current records</button> : <button type="submit" className={primaryButton} disabled={saving || (editor?.kind === 'task' && (!taskForm.ownerId || !taskForm.contactKey))}>{saving ? 'Saving…' : editor?.kind === 'contact' ? editor.existing ? 'Save contact changes' : 'Create contact' : editor?.existing ? 'Save task changes' : 'Create follow-up'}</button>}</div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
