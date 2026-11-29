'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, RefreshCw, Users, Workflow } from 'lucide-react'
import { PRESENCE_REASON_LABELS, type WorkRoutingOverview, type RoutingSweepResult } from '@/lib/work-routing-policy'

const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'
const cell = 'border-b border-border px-3 py-3 text-left align-top'
const date = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Not recorded'
const roles: Record<string, string> = { sales_agent: 'Sales', support_team: 'Support', developer_team: 'Development', buying_team: 'Buying', finance_team: 'Finance' }
const types: Record<string, string> = { order: 'Order', quote: 'Lead', chat: 'Chat' }
function overview(value: unknown): value is WorkRoutingOverview {
  if (!value || typeof value !== 'object') return false
  const row = value as WorkRoutingOverview
  const count = (number: unknown) => Number.isSafeInteger(number) && Number(number) >= 0
  const timestamp = (value: unknown) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
  return typeof row.checkedAt === 'string' && timestamp(row.checkedAt) && typeof row.settings?.enabled === 'boolean' && typeof row.settings.updatedAt === 'string' && timestamp(row.settings.updatedAt)
    && Array.isArray(row.staff) && Array.isArray(row.recentAssignments) && Boolean(row.backlog && row.eligibleUsers && row.limits)
    && [row.backlog.orders, row.backlog.quotes, row.backlog.chats, row.eligibleUsers.sales, row.eligibleUsers.support, row.eligibleUsers.buying, row.eligibleUsers.finance, row.limits.staff, row.limits.staffTotal, row.limits.assignments, row.limits.sweep].every(count)
    && typeof row.limits.staffTruncated === 'boolean' && typeof row.note === 'string'
    && row.staff.every(staff => staff && typeof staff.id === 'string' && typeof staff.name === 'string' && Object.hasOwn(roles, staff.role) && typeof staff.status === 'string'
      && ['available', 'away'].includes(staff.availability) && typeof staff.eligible === 'boolean' && Object.hasOwn(PRESENCE_REASON_LABELS, staff.reason)
      && timestamp(staff.lastHeartbeatAt) && timestamp(staff.lastInteractionAt) && Boolean(staff.assignments) && [staff.assignments.orders, staff.assignments.quotes, staff.assignments.chats].every(count))
    && row.recentAssignments.every(item => item && typeof item.id === 'string' && Object.hasOwn(types, item.recordType) && typeof item.recordId === 'string' && typeof item.staffId === 'string'
      && (item.staffName === null || typeof item.staffName === 'string') && typeof item.assignedAt === 'string' && timestamp(item.assignedAt) && typeof item.sourceUrl === 'string')
}
function workLink(value: string) {
  try {
    const url = new URL(value, 'https://auapw.invalid')
    return url.origin === 'https://auapw.invalid' && ['/admin/orders', '/admin/quotes', '/admin/chats', '/admin/operations'].includes(url.pathname) ? `${url.pathname}${url.search}` : null
  } catch { return null }
}
async function request(init?: RequestInit) {
  const response = await fetch('/api/admin/work-routing', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(30000), ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Work routing is unavailable. Refresh its saved status.')
  return data as unknown
}

export function WorkRoutingClient() {
  const [data, setData] = useState<WorkRoutingOverview | null>(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const reading = useRef(false), writing = useRef(false)
  const load = useCallback(async () => {
    if (reading.current || writing.current) return
    reading.current = true; setLoading(true)
    try {
      const result = await request()
      if (!overview(result)) throw new Error('The routing overview could not be verified. No availability or backlog totals are inferred.')
      setData(result); setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Work routing is unavailable.') }
    finally { reading.current = false; setLoading(false) }
  }, [])
  useEffect(() => {
    void load()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 15000)
    return () => window.clearInterval(interval)
  }, [load])
  async function mutate(kind: 'settings' | 'sweep') {
    if (!data || writing.current || reading.current || error) return
    writing.current = true; setBusy(true); setNotice(''); setActionError('')
    try {
      const result = await request({ method: kind === 'settings' ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(kind === 'settings' ? { enabled: !data.settings.enabled, expectedUpdatedAt: data.settings.updatedAt } : { action: 'sweep' }) })
      if (kind === 'sweep') {
        const sweep = result as RoutingSweepResult
        if (!sweep || !Number.isSafeInteger(sweep.limit) || sweep.limit < 1 || !Number.isSafeInteger(sweep.assigned) || sweep.assigned < 0 || sweep.assigned > sweep.limit || !Array.isArray(sweep.assignments) || sweep.assignments.length !== sweep.assigned || typeof sweep.enabled !== 'boolean') throw new Error('The assignment result was not confirmed. Refresh the assignment history before trying again.')
        setNotice(sweep.enabled ? `${sweep.assigned} item${sweep.assigned === 1 ? '' : 's'} assigned in this check (maximum ${sweep.limit}). Existing owners were preserved.` : 'Automatic assignment is paused. No new items were assigned.')
      } else {
        if (!overview(result)) throw new Error('The saved routing setting could not be verified. Review its current state before another change.')
        setData(result)
        setNotice(`Automatic assignment is ${result.settings.enabled ? 'enabled' : 'paused'} in the confirmed saved settings.`)
      }
      setError('')
    } catch (failure) { setActionError(failure instanceof Error ? failure.message : 'The action was not confirmed. Refresh its saved status before another action.') }
    finally { writing.current = false; setBusy(false); await load() }
  }
  return <div className="space-y-6">
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary"><Workflow className="size-4" aria-hidden="true" />Automatic work assignment</p><h1 className="mt-2 text-2xl font-bold">Available team & incoming work</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">New leads and orders go to eligible sales agents. Open support chats go to eligible support staff. Routing uses current availability and assigned workload, with an audit record for every automatic assignment.</p></div>
        <button type="button" disabled={loading || busy} onClick={() => void load()} className={button}><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${data?.settings.enabled && !error ? 'border-green-600/30 bg-green-600/10 text-green-800 dark:text-green-300' : 'border-border bg-muted'}`}>{error ? 'Current state unconfirmed' : data ? data.settings.enabled ? 'Automatic assignment enabled' : 'Automatic assignment paused' : 'Loading configuration'}</span>
        <button type="button" disabled={!data || busy || loading || Boolean(error)} onClick={() => void mutate('settings')} className={button}>{data?.settings.enabled ? 'Pause automatic assignment' : 'Enable automatic assignment'}</button>
        <button type="button" disabled={!data?.settings.enabled || busy || loading || Boolean(error)} onClick={() => void mutate('sweep')} className={button}>Assign waiting work now<ArrowRight className="size-4" aria-hidden="true" /></button>
      </div>
      {data ? <p className="mt-3 text-xs text-muted-foreground">{error ? 'Last confirmed view' : 'Checked'}: {date(data.checkedAt)}. Routing pauses when no eligible user is available; existing assignments stay with their current owner.</p> : null}
      {notice ? <p className="mt-3 rounded-lg bg-muted p-3 text-sm" role="status">{notice}</p> : null}
      {actionError ? <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{actionError} Check the refreshed settings and assignment history before another action.</p> : null}
      {error ? <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{error}{data ? ' Last confirmed data remains below.' : ''}</p> : null}
    </section>
    {data ? <>
      <section aria-label="Routing counts" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[
        ['Available sales agents', data.eligibleUsers.sales], ['Available support staff', data.eligibleUsers.support],
        ['Available buyers', data.eligibleUsers.buying], ['Available finance staff', data.eligibleUsers.finance],
        ['Unassigned leads', data.backlog.quotes], ['Unassigned orders', data.backlog.orders], ['Unassigned open chats', data.backlog.chats],
      ].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{value}</p></div>)}</section>
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <h2 className="flex items-center gap-2 border-b border-border p-4 font-semibold"><Users className="size-4" aria-hidden="true" />Team availability and workload</h2>
        <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{['User', 'Department', 'Account', 'Availability setting', 'Current eligibility', 'Latest heartbeat', 'Latest interaction', 'Orders', 'Leads', 'Chats'].map(label => <th key={label} className={cell}>{label}</th>)}</tr></thead><tbody>{data.staff.map(staff => <tr key={staff.id}>
          <td className={cell}><span className="font-medium">{staff.name}</span><span className="mt-1 block font-mono text-[11px] text-muted-foreground">{staff.id}</span></td><td className={cell}>{roles[staff.role] || staff.role}</td><td className={cell}>{staff.status}</td><td className={cell}>{staff.availability === 'available' ? 'Available' : 'Away'}</td><td className={cell}><span className={staff.eligible ? 'text-green-700 dark:text-green-300' : 'text-muted-foreground'}>{PRESENCE_REASON_LABELS[staff.reason]}</span></td><td className={cell}>{date(staff.lastHeartbeatAt)}</td><td className={cell}>{date(staff.lastInteractionAt)}</td><td className={cell}>{staff.assignments.orders}</td><td className={cell}>{staff.assignments.quotes}</td><td className={cell}>{staff.assignments.chats}</td>
        </tr>)}</tbody></table></div>
        {!data.staff.length ? <p className="p-5 text-sm text-muted-foreground">No staff profiles were returned. Create individual users in Users & access.</p> : null}
        <p className="p-4 text-xs text-muted-foreground">Showing {data.staff.length} of {data.limits.staffTotal} users{data.limits.staffTruncated ? ` (first ${data.limits.staff}; list is truncated)` : ''}. Workload columns above count source orders, leads and chats. <Link href="/admin/order-operations" className="text-primary underline">Open the order desk for purchase orders and assigned cases.</Link> A visible tab with recent interaction is a browser-reported signal. It does not prove a person is working or reveal their screen contents.</p>
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-card"><h2 className="border-b border-border p-4 font-semibold">Recent automatic assignments</h2><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{['Assigned at', 'Work type', 'Exact record', 'Assigned to'].map(label => <th key={label} className={cell}>{label}</th>)}</tr></thead><tbody>{data.recentAssignments.map(item => { const href = workLink(item.sourceUrl); return <tr key={item.id}><td className={cell}>{date(item.assignedAt)}</td><td className={cell}>{types[item.recordType]}</td><td className={cell}>{href ? <Link href={href} className="font-mono text-xs text-primary underline">{item.recordId}</Link> : <span className="font-mono text-xs">{item.recordId}</span>}</td><td className={cell}>{item.staffName || item.staffId}</td></tr> })}</tbody></table></div>{!data.recentAssignments.length ? <p className="p-5 text-sm text-muted-foreground">No automatic assignment events were returned.</p> : null}<p className="p-4 text-xs text-muted-foreground">Latest {data.limits.assignments} events at most. Each check assigns up to {data.limits.sweep} waiting items. {data.note}</p></section>
    </> : loading ? <p className="text-sm text-muted-foreground" role="status">Loading current team and waiting work…</p> : null}
  </div>
}
