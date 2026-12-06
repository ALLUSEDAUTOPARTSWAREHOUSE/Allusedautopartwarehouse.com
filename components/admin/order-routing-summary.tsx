'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Workflow } from 'lucide-react'
import type { OperationsRoutingOverview, OperationsRoutingResult } from '@/lib/order-operations-routing'

function valid(value: unknown): value is OperationsRoutingOverview {
  if (!value || typeof value !== 'object') return false
  const data = value as OperationsRoutingOverview
  return typeof data.checkedAt === 'string' && Number.isFinite(Date.parse(data.checkedAt)) && typeof data.enabled === 'boolean'
    && !!data.waiting && [data.waiting.purchaseOrders, data.waiting.supportCases, data.waiting.supplierRecoveries, data.waiting.financialCases].every(n => Number.isSafeInteger(n) && n >= 0)
    && Array.isArray(data.recent) && data.recent.every(item => item && typeof item.id === 'string' && typeof item.orderId === 'string' && typeof item.summary === 'string' && typeof item.createdAt === 'string')
}
async function request(init?: RequestInit) {
  const response = await fetch('/api/admin/order-operations-routing', { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20000), ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Purchasing and case assignment is unavailable.')
  return data as unknown
}
export function OrderRoutingSummary({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<OperationsRoutingOverview | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true)
  const writing = useRef(false), reading = useRef(false)
  const refresh = useCallback(async () => {
    if (writing.current || reading.current) return
    reading.current = true; setLoading(true)
    try {
      const result = await request()
      if (!valid(result)) throw new Error('Current purchasing and case assignment totals could not be verified.')
      setData(result); setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Assignment overview is unavailable.') }
    finally { reading.current = false; setLoading(false) }
  }, [])
  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 30000)
    return () => window.clearInterval(interval)
  }, [refresh])
  async function assign() {
    if (reading.current || writing.current || !data?.enabled || error) return
    writing.current = true; setBusy(true); setNotice('')
    try {
      const result = await request({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sweep' }) }) as OperationsRoutingResult
      if (!result || typeof result.enabled !== 'boolean' || !Number.isSafeInteger(result.limit) || result.limit < 1 || !Number.isSafeInteger(result.assigned) || result.assigned < 0 || result.assigned > result.limit || !Array.isArray(result.assignments) || result.assignments.length !== result.assigned) throw new Error('The assignment outcome could not be verified. Check current owners before another action.')
      setNotice(result.enabled ? `${result.assigned} purchasing or case records assigned. Existing owners were preserved.` : 'Automatic assignment is paused. No records were assigned.')
    } catch (failure) { setNotice(failure instanceof Error ? failure.message : 'Assignment could not be confirmed. Refresh current owners before another action.') }
    finally { writing.current = false; setBusy(false); await refresh() }
  }
  return <section aria-labelledby={compact ? 'operations-routing-summary' : 'operations-routing-heading'} className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 id={compact ? 'operations-routing-summary' : 'operations-routing-heading'} className="flex items-center gap-2 text-xl font-semibold"><Workflow className="size-5 text-primary" aria-hidden="true" />Buying, refunds & case assignment</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Available buyers receive purchase orders and supplier recoveries. Support receives support cases. Finance receives customer refunds, disputes and store credit work.</p></div><button type="button" disabled={busy || loading} onClick={() => void refresh()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button></header>
    {error ? <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error}{data ? ' Last confirmed counts remain below.' : ''}</p> : null}
    {data ? <><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
      ['Waiting purchase orders', data.waiting.purchaseOrders], ['Waiting support cases', data.waiting.supportCases], ['Waiting supplier recoveries', data.waiting.supplierRecoveries], ['Waiting finance cases', data.waiting.financialCases],
    ].map(([label, count]) => <div key={String(label)} className="rounded-xl border border-border bg-muted/20 p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{count}</p></div>)}</div><p className="text-sm text-muted-foreground">{error ? 'Last confirmed' : 'Checked'} {new Date(data.checkedAt).toLocaleString()}. {data.enabled ? 'Auto mode enabled.' : 'Auto mode paused.'} The lowest current workload is preferred; assigned work keeps its owner.</p></> : loading ? <p role="status" className="text-sm text-muted-foreground">Checking waiting purchasing and cases…</p> : null}
    <div className="flex flex-wrap items-center gap-3"><Link href="/admin/order-operations" className="rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground">Open order desk</Link><Link href="/admin/team" className="rounded-lg border border-border px-4 py-2.5 text-sm">Users & invitations</Link>{compact ? <Link href="/admin/work-routing" className="text-sm text-primary underline">Manage automatic assignment</Link> : <button type="button" disabled={busy || loading || !data?.enabled || !!error} onClick={() => void assign()} className="rounded-lg border border-border px-4 py-2.5 text-sm disabled:opacity-50">{busy ? 'Checking assignments…' : 'Assign purchasing & cases now'}</button>}</div>
    {notice ? <p role="status" className="rounded-lg bg-muted p-3 text-sm">{notice}</p> : null}
    {!compact && data ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><caption className="mb-3 text-left font-medium">Recent purchasing and case assignments</caption><thead><tr>{['Time', 'Order', 'Assignment'].map(label => <th key={label} className="border-b border-border px-3 py-3 text-left">{label}</th>)}</tr></thead><tbody>{data.recent.map(item => <tr key={item.id}><td className="border-b border-border px-3 py-3">{new Date(item.createdAt).toLocaleString()}</td><td className="border-b border-border px-3 py-3"><Link href={`/admin/order-operations/${encodeURIComponent(item.orderId)}`} className="text-primary underline">{item.orderId}</Link></td><td className="border-b border-border px-3 py-3">{item.summary}</td></tr>)}</tbody></table>{!data.recent.length ? <p className="py-4 text-sm text-muted-foreground">No purchasing or case routing events were returned.</p> : null}<p className="mt-3 text-sm text-muted-foreground">Latest {data.historyLimit} routing events at most. Each order also keeps its operational change history.</p></div> : null}
  </section>
}
