'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { CheckCheck, ChevronLeft, ChevronRight, MessageSquare, RefreshCw, Send } from 'lucide-react'
import {
  staffChatActionSchema,
  staffChatIdSchema,
  type StaffChatAction,
  type StaffChatConversation,
  type StaffChatDetail,
  type StaffChatIndex,
  type StaffChatSaveResult,
} from '@/lib/work-routing-policy'

type Filter = 'open' | 'closed' | 'all'
type Reply = Extract<StaffChatAction, { action: 'reply' }>
const button = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'
const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Not recorded'
const validDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))

function conversation(value: unknown): value is StaffChatConversation {
  if (!value || typeof value !== 'object') return false
  const row = value as StaffChatConversation
  return staffChatIdSchema.safeParse(row.id).success && (row.customerName === null || typeof row.customerName === 'string')
    && (row.status === 'open' || row.status === 'closed') && typeof row.unreadForStaff === 'boolean'
    && validDate(row.lastMessageAt) && validDate(row.createdAt) && validDate(row.assignedAt)
}

class ChatRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function request(url: string, action?: StaffChatAction): Promise<unknown> {
  const response = await fetch(url, {
    credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(30000),
    ...(action ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(action) } : {}),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new ChatRequestError(typeof result?.error === 'string' ? result.error : 'The conversation request could not be completed.', response.status)
  return result
}

async function readIndex(url: string): Promise<StaffChatIndex> {
  const result = await request(url) as StaffChatIndex
  const page = Number(new URL(url, 'https://auapw.invalid').searchParams.get('page'))
  if (!result || !validDate(result.checkedAt) || !Array.isArray(result.conversations) || !result.conversations.every(conversation)
    || !result.pagination || result.pagination.page !== page || result.pagination.pageSize !== 25
    || !Number.isSafeInteger(result.pagination.total) || result.pagination.total < 0
    || result.conversations.length > result.pagination.pageSize || typeof result.pagination.hasMore !== 'boolean') {
    throw new Error('The assigned conversation index could not be verified. No empty result or total is inferred.')
  }
  return result
}

async function readDetail(url: string): Promise<StaffChatDetail> {
  const result = await request(url) as StaffChatDetail
  const requestedId = decodeURIComponent(url.split('/').at(-1) || '')
  if (!result || !validDate(result.checkedAt) || !conversation(result.conversation) || result.conversation.id !== requestedId
    || !Number.isSafeInteger(result.messageLimit) || result.messageLimit < 1 || result.messageLimit > 100
    || typeof result.hasMore !== 'boolean' || !Array.isArray(result.messages) || result.messages.length > result.messageLimit
    || !result.messages.every(message => message && typeof message.id === 'string' && (message.sender === 'customer' || message.sender === 'admin') && typeof message.body === 'string' && validDate(message.createdAt))) {
    throw new Error('The requested conversation could not be verified. Replies remain disabled until it loads correctly.')
  }
  return result
}

function savedResult(value: unknown, action: StaffChatAction): value is StaffChatSaveResult {
  const row = value as StaffChatSaveResult | null
  return Boolean(row && row.saved === true && typeof row.duplicate === 'boolean' && validDate(row.checkedAt)
    && row.messageId === (action.action === 'reply' ? action.requestId : null))
}

// Only an unconfirmed reply is retained in this tab, scoped to the signed-in
// staff identity and exact conversation. It is never automatically replayed.
const pendingEvent = 'auapw-staff-chat-pending'
function subscribePending(callback: () => void) {
  window.addEventListener(pendingEvent, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(pendingEvent, callback); window.removeEventListener('storage', callback) }
}
function readPending(key: string) {
  try { return window.sessionStorage.getItem(key) || '' } catch { return '' }
}
function writePending(key: string, value: Reply | null) {
  try {
    if (value) window.sessionStorage.setItem(key, JSON.stringify(value))
    else window.sessionStorage.removeItem(key)
    window.dispatchEvent(new Event(pendingEvent))
  } catch { /* In-memory state still preserves the exact request during this view. */ }
}
function restorePending(value: string): Reply | null {
  try { const parsed = staffChatActionSchema.safeParse(JSON.parse(value)); return parsed.success && parsed.data.action === 'reply' ? parsed.data : null }
  catch { return null }
}
const noPendingOnServer = () => ''

export function AssignedChatWorkspace({ staffId, selectedChatId = null }: { staffId: string; selectedChatId?: string | null }) {
  const [filter, setFilter] = useState<Filter>('open')
  const [page, setPage] = useState(1)
  const { data, error, isLoading, isValidating, mutate } = useSWR<StaffChatIndex>(
    `/api/staff/chats?status=${filter}&page=${page}&pageSize=25`, readIndex,
    { refreshInterval: 15000, keepPreviousData: false, shouldRetryOnError: false },
  )
  const refreshIndex = useCallback(() => { void mutate().catch(() => undefined) }, [mutate])
  const current = error ? null : data
  const pages = current ? Math.max(1, Math.ceil(current.pagination.total / current.pagination.pageSize)) : null
  const start = current?.conversations.length ? (page - 1) * current.pagination.pageSize + 1 : 0
  const end = current ? start ? start + current.conversations.length - 1 : 0 : 0

  return <section aria-labelledby="assigned-chats-title" className="overflow-hidden rounded-2xl border border-border bg-card">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
      <div><h2 id="assigned-chats-title" className="flex items-center gap-2 text-xl font-semibold"><MessageSquare className="size-5 text-primary" aria-hidden="true" />My customer chats</h2><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Open the conversations assigned to your account, review the customer&apos;s messages and reply in this workspace. Every saved reply and status change is recorded.</p></div>
      <button type="button" onClick={refreshIndex} disabled={isValidating} className={button}><RefreshCw className={`size-4 ${isValidating ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh chats</button>
    </header>
    <div className="grid min-h-[35rem] lg:grid-cols-[minmax(18rem,24rem)_1fr]">
      <aside aria-label="Assigned conversations" className="min-w-0 border-b border-border lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 border-b border-border p-4"><label htmlFor="assigned-chat-status" className="text-sm font-medium">Status</label><select id="assigned-chat-status" value={filter} onChange={event => { setFilter(event.target.value as Filter); setPage(1) }} className="min-h-10 flex-1 rounded-lg border border-input bg-background px-3 text-sm"><option value="open">Open chats</option><option value="closed">Closed chats</option><option value="all">All assigned chats</option></select></div>
        {error ? <div className="p-4 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Assigned chats are unavailable.'} Refresh to check your current assignments.</div> : isLoading || !current ? <p className="p-4 text-sm text-muted-foreground" role="status">Loading assigned conversations…</p> : <>
          <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">{start}–{end} of {current.pagination.total} matching chats · Checked {date(current.checkedAt)}</p>
          <ul className="max-h-[42rem] overflow-y-auto">
            {current.conversations.map(chat => <li key={chat.id} className="border-b border-border last:border-0">
              <Link href={`/staff/support?chatId=${encodeURIComponent(chat.id)}`} scroll={false} aria-current={selectedChatId === chat.id ? 'true' : undefined} className={`block space-y-2 p-4 outline-offset-[-3px] hover:bg-muted/60 ${selectedChatId === chat.id ? 'bg-primary/5 ring-1 ring-inset ring-primary/30' : ''}`}>
                <span className="flex items-start justify-between gap-2"><span className="break-words font-semibold">{chat.customerName || 'Website visitor'}</span><span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{chat.status}</span></span>
                {chat.unreadForStaff ? <span className="inline-block rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Unread customer messages</span> : <span className="block text-xs text-muted-foreground">Marked read</span>}
                <span className="block space-y-1 text-xs text-muted-foreground"><span className="block">Last message: {date(chat.lastMessageAt)}</span><span className="block">Assigned: {date(chat.assignedAt)}</span><span className="block">Started: {date(chat.createdAt)}</span><span className="block break-all font-mono">{chat.id}</span></span>
                <span className="block text-xs font-semibold text-primary">Open conversation</span>
              </Link>
            </li>)}
          </ul>
          {!current.conversations.length ? <p className="p-5 text-sm text-muted-foreground">{current.pagination.total ? 'This page no longer contains matching conversations. Return to the first page.' : `No ${filter === 'all' ? '' : `${filter} `}chats are currently assigned to you.`}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3">
            <button type="button" disabled={page <= 1 || isValidating} onClick={() => setPage(value => Math.max(1, value - 1))} className={button}><ChevronLeft className="size-4" aria-hidden="true" />Previous</button>
            <span className="text-xs text-muted-foreground">Page {page} of {pages}</span>
            <button type="button" disabled={!current.pagination.hasMore || page >= 10000 || isValidating} onClick={() => setPage(value => Math.min(10000, value + 1))} className={button}>Next<ChevronRight className="size-4" aria-hidden="true" /></button>
            {pages && page > pages ? <button type="button" onClick={() => setPage(1)} className={`${button} w-full`}>Return to first page</button> : null}
          </div>
        </>}
      </aside>
      {selectedChatId ? <AssignedChatThread key={`${staffId}:${selectedChatId}`} id={selectedChatId} staffId={staffId} onChanged={refreshIndex} /> : <div className="flex min-h-64 items-center justify-center p-8 text-center text-sm text-muted-foreground">Select an assigned conversation to read messages and reply.</div>}
    </div>
  </section>
}

export function AssignedChatThread({ id, staffId, onChanged }: { id: string; staffId: string; onChanged: () => void }) {
  const url = `/api/staff/chats/${encodeURIComponent(id)}`
  const { data, error, isLoading, isValidating, mutate } = useSWR<StaffChatDetail>(url, readDetail, { refreshInterval: 5000, shouldRetryOnError: false })
  const storageKey = `auapw:pending-chat-reply:${staffId}:${id}`
  const snapshot = useCallback(() => readPending(storageKey), [storageKey])
  const cached = useSyncExternalStore(subscribePending, snapshot, noPendingOnServer)
  const [pendingInMemory, setPendingInMemory] = useState<Reply | null>(null)
  const pending = pendingInMemory || restorePending(cached)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState<StaffChatAction['action'] | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [readUnconfirmed, setReadUnconfirmed] = useState(false)
  const writing = useRef(false)
  const opened = useRef(false)
  const current = error ? null : data

  const refresh = useCallback(() => { void mutate().catch(() => undefined); onChanged() }, [mutate, onChanged])
  const markRead = useCallback(async () => {
    if (writing.current) return
    writing.current = true; setSaving('mark_read'); setReadUnconfirmed(false)
    try {
      const action: StaffChatAction = { action: 'mark_read' }
      if (!savedResult(await request(url, action), action)) throw new Error('The read receipt was not confirmed.')
      refresh()
    } catch { setReadUnconfirmed(true) }
    finally { writing.current = false; setSaving(null) }
  }, [url, refresh])

  useEffect(() => {
    if (!data || error || opened.current) return
    opened.current = true
    void markRead()
  }, [data, error, markRead])

  async function reply(event?: FormEvent, retry = false) {
    event?.preventDefault()
    if (!current || writing.current || (pending && !retry) || (!pending && retry)) return
    const parsed = staffChatActionSchema.safeParse(pending || { action: 'reply', requestId: crypto.randomUUID(), body: draft })
    if (!parsed.success || parsed.data.action !== 'reply') { setActionError('Write a reply between 1 and 2,000 characters.'); return }
    const action = parsed.data
    const alreadyUnconfirmed = Boolean(pending)
    writing.current = true; setSaving('reply'); setActionError(''); setNotice('')
    setPendingInMemory(action); writePending(storageKey, action)
    let saved = false
    try {
      const result = await request(url, action)
      if (!savedResult(result, action)) throw new Error('The server did not confirm this exact message ID.')
      saved = true
      setPendingInMemory(null); writePending(storageKey, null); setDraft('')
      setNotice(result.duplicate ? 'This exact reply was already saved. No second message was created.' : `Reply saved in this conversation at ${date(result.checkedAt)}.`)
    } catch (failure) {
      if (!alreadyUnconfirmed && failure instanceof ChatRequestError && failure.status >= 400 && failure.status < 500) {
        setPendingInMemory(null); writePending(storageKey, null)
        setActionError(`Reply was not saved: ${failure.message}`)
      } else {
        setActionError('Reply confirmation is pending. The server may have saved it. Use Retry same reply to check or save this exact message without creating a duplicate. Keep this conversation open until it is confirmed.')
      }
    } finally { writing.current = false; setSaving(null) }
    if (saved) refresh()
  }

  async function setStatus() {
    if (!current || writing.current || pending) return
    const status = current.conversation.status === 'open' ? 'closed' : 'open'
    const action: StaffChatAction = { action: 'set_status', status }
    writing.current = true; setSaving('set_status'); setActionError(''); setNotice('')
    let saved = false
    try {
      const result = await request(url, action)
      if (!savedResult(result, action)) throw new Error('The status save was not confirmed.')
      saved = true; setNotice(`Conversation status saved as ${status}.`)
    } catch (failure) { setActionError(`${failure instanceof Error ? failure.message : 'The status change was not confirmed.'} Refresh the conversation before changing its status again.`) }
    finally { writing.current = false; setSaving(null) }
    if (saved) refresh()
    else void mutate().catch(() => undefined)
  }

  return <section aria-label="Selected assigned conversation" className="flex min-w-0 flex-col">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
      <div className="min-w-0"><h3 className="break-words text-lg font-semibold">{current?.conversation.customerName || 'Assigned conversation'}</h3><p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">{id}</p>{current ? <p className="mt-2 text-xs text-muted-foreground">{current.conversation.status === 'open' ? 'Open' : 'Closed'} · Assigned {date(current.conversation.assignedAt)} · Checked {date(current.checkedAt)}</p> : null}</div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={refresh} disabled={Boolean(saving) || isValidating} className={button}><RefreshCw className="size-4" aria-hidden="true" />Refresh conversation</button>{current ? <button type="button" onClick={() => void setStatus()} disabled={Boolean(saving) || Boolean(pending)} className={button}>{current.conversation.status === 'open' ? 'Close chat' : 'Reopen chat'}</button> : null}</div>
    </header>
    {error ? <p className="m-4 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'This assigned conversation is unavailable.'} Messages and replies are hidden until current access is confirmed.</p> : isLoading || !current ? <p className="p-5 text-sm text-muted-foreground" role="status">Loading this exact assigned conversation…</p> : <>
      {current.hasMore ? <p className="border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">Showing the latest {current.messageLimit} messages. Older messages are not included in this view.</p> : null}
      <div role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions" className="flex max-h-[35rem] min-h-64 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {current.messages.map(message => <article key={message.id} className={`max-w-[90%] rounded-xl px-4 py-3 text-sm ${message.sender === 'admin' ? 'self-end bg-primary text-primary-foreground' : 'self-start border border-border bg-muted/50'}`}><p className="mb-1 text-[11px] font-semibold opacity-80">{message.sender === 'admin' ? 'Support team' : 'Customer'}</p><p className="whitespace-pre-wrap break-words">{message.body}</p><time dateTime={message.createdAt} className="mt-2 block text-[10px] opacity-75">{date(message.createdAt)}</time></article>)}
        {!current.messages.length ? <p className="text-sm text-muted-foreground">No messages were returned for this conversation.</p> : null}
      </div>
      {readUnconfirmed || current.conversation.unreadForStaff ? <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3"><p className="text-xs text-muted-foreground" role={readUnconfirmed ? 'alert' : undefined}>{readUnconfirmed ? 'The read receipt was not confirmed.' : 'The latest customer messages have not been marked read.'}</p><button type="button" disabled={Boolean(saving)} onClick={() => void markRead()} className={button}><CheckCheck className="size-4" aria-hidden="true" />Mark messages read</button></div> : null}
    </>}
    <form onSubmit={event => void reply(event)} aria-label="Reply to assigned customer chat" className="mt-auto space-y-3 border-t border-border p-4">
      {notice ? <p className="rounded-lg bg-muted p-3 text-sm" role="status">{notice}</p> : null}
      {actionError ? <p className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive" role="alert">{actionError}</p> : null}
      {pending ? <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm"><p className="font-medium">Reply awaiting confirmation</p><p className="mt-1 text-xs text-muted-foreground">The exact message and its ID are retained for an explicit retry in this tab. A retry does not create a second copy.</p><p className="mt-2 break-all font-mono text-[11px] text-muted-foreground">Message ID: {pending.requestId}</p></div> : null}
      <label htmlFor={`staff-chat-reply-${id}`} className="block text-sm font-medium">Customer reply</label>
      <textarea id={`staff-chat-reply-${id}`} name="reply" value={pending?.body ?? draft} onChange={event => setDraft(event.target.value)} disabled={!current || Boolean(saving) || Boolean(pending)} maxLength={2000} rows={3} aria-describedby={`staff-chat-reply-help-${id}`} className="min-h-24 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-60" placeholder="Write a reply to this customer…" />
      <div className="flex flex-wrap items-center justify-between gap-3"><p id={`staff-chat-reply-help-${id}`} className="max-w-md text-xs text-muted-foreground">{(pending?.body ?? draft).length}/2,000 characters. Send reply posts to this website chat. It does not send an email or place a call.{current?.conversation.status === 'closed' ? ' A saved reply reopens this chat.' : ''}</p>{pending ? <button type="button" onClick={() => void reply(undefined, true)} disabled={!current || Boolean(saving)} className={button}>{saving === 'reply' ? 'Confirming reply…' : 'Retry same reply'}</button> : <button type="submit" disabled={!current || Boolean(saving) || !draft.trim()} className={`${button} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}><Send className="size-4" aria-hidden="true" />{saving === 'reply' ? 'Saving reply…' : 'Send reply'}</button>}</div>
    </form>
  </section>
}
