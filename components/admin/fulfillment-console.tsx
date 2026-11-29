'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShipmentForm } from '@/components/admin/shipment-form'
import { SHIPMENT_EMAIL_LABELS, SHIPMENT_STATUS_LABELS, type FulfillmentOrder, type ShipmentEmailStatus } from '@/lib/fulfillment-policy'

type Overview = {
  automaticEmail: boolean; configuration: { ready: boolean; sender: string | null; cronConfigured: boolean };
  totals: Array<{ status: ShipmentEmailStatus; count: number }>; jobs: Array<{ id: string; ordernumber: string; status: ShipmentEmailStatus; attempts: number; last_code: string | null; updated_at: string; provider_id: string | null }>;
  note: string; jobLimit: number
}
export function FulfillmentConsole({ admin = false }: { admin?: boolean }) {
  const [orders, setOrders] = useState<FulfillmentOrder[]>([]), [overview, setOverview] = useState<Overview | null>(null)
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [page, setPage] = useState(1), [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [loaded, setLoaded] = useState(false), [confirm, setConfirm] = useState(false)
  const load = useCallback(async () => {
    setBusy(true); setError('')
    try {
      const [orderResponse, overviewResponse] = await Promise.all([fetch(`/api/fulfillment?page=${page}&q=${encodeURIComponent(query)}`, { cache: 'no-store' }), admin ? fetch('/api/admin/fulfillment', { cache: 'no-store' }) : Promise.resolve(null)])
      const data = await orderResponse.json()
      if (!orderResponse.ok) throw new Error(data.error || 'The shipment index could not be loaded.')
      setOrders(data.orders); setHasMore(data.hasMore); setLoaded(true)
      if (overviewResponse) { const settings = await overviewResponse.json(); if (!overviewResponse.ok) throw new Error(settings.error || 'Automatic email settings are unavailable.'); setOverview(settings) }
    } catch (cause) { setLoaded(false); setError(cause instanceof Error ? cause.message : 'Shipment data is unavailable.') }
    finally { setBusy(false) }
  }, [admin, page, query])
  useEffect(() => { void load() }, [load])
  async function toggleAuto() {
    if (!overview || !confirm) return
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/admin/fulfillment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ automaticEmail: !overview.automaticEmail, confirm: true }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'The automatic email setting was not saved.')
      setConfirm(false); await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The setting could not be saved.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <header className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-bold">{admin ? 'Order fulfillment' : 'Your assigned shipment updates'}</h2><p className="mt-1 text-sm text-muted-foreground">Record carrier and tracking information, publish a customer timeline, and follow notification results.</p></div><button type="button" disabled={busy} onClick={() => void load()} className="rounded-md border border-border px-3 py-2 text-sm">{busy ? 'Loading…' : 'Refresh'}</button></header>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">{error}</p>}
    {admin && overview && <section className="rounded-xl border border-border bg-card p-5">
      <h3 className="font-semibold">Automatic customer email · {overview.automaticEmail ? 'Enabled' : 'Paused'}</h3>
      <p className="mt-2 text-sm text-muted-foreground">New tracking saves create one customer email when enabled. Pausing stops queued work from starting; an email already in flight can finish. Previously held updates stay held when enabled. Customer timeline updates are published on every successful save.</p>
      <p className="mt-2 text-xs text-muted-foreground">Sender: {overview.configuration.sender || 'Custom sender not configured'} · Scheduler secret: {overview.configuration.cronConfigured ? 'Configured' : 'Missing'} · Sending configuration: {overview.configuration.ready ? 'Present (verify domain in Communications)' : 'Incomplete'}</p>
      <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} /><span>I confirm {overview.automaticEmail ? 'pausing automatic shipment emails' : 'sending customer emails automatically for new tracking updates'}.</span></label>
      <button type="button" disabled={!confirm || busy || (!overview.automaticEmail && !overview.configuration.ready)} onClick={() => void toggleAuto()} className="mt-3 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{overview.automaticEmail ? 'Pause automatic email' : 'Enable automatic email'}</button>
    </section>}
    <form className="flex gap-2" onSubmit={event => { event.preventDefault(); setPage(1); setQuery(search) }}><label className="sr-only" htmlFor="fulfillment-search">Search order or customer</label><input id="fulfillment-search" value={search} onChange={event => setSearch(event.target.value)} maxLength={100} placeholder="Search order number or customer" className="min-w-0 flex-1 rounded-md border border-border bg-background p-2 text-sm" /><button className="rounded-md border border-border px-4 text-sm">Search</button></form>
    {loaded && !orders.length && <p className="rounded-lg border border-dashed border-border p-6 text-sm">No {admin ? '' : 'assigned '}orders match this page.</p>}
    {loaded && orders.map(order => <article key={order.id} className="rounded-xl border border-border bg-card p-4"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-mono font-semibold">{order.orderNumber}</h3><p className="text-sm text-muted-foreground">{order.customerName || 'Customer'} · Order state: {order.orderStatus}</p></div><p className="text-sm">{order.shipment ? SHIPMENT_STATUS_LABELS[order.shipment.shipmentStatus] : 'No tracking recorded'}</p></div><ShipmentForm orderId={order.id} orderNumber={order.orderNumber} /></article>)}
    {loaded && <nav aria-label="Shipment orders pages" className="flex items-center gap-4 text-sm"><button disabled={busy || page === 1} onClick={() => setPage(value => value - 1)} className="text-primary underline disabled:opacity-40">Previous</button><span>Page {page} · up to 25 orders</span><button disabled={busy || !hasMore} onClick={() => setPage(value => value + 1)} className="text-primary underline disabled:opacity-40">Next</button></nav>}
    {admin && overview && <section className="rounded-xl border border-border p-5"><h3 className="font-semibold">Shipment email activity</h3><p className="mt-2 text-sm text-muted-foreground">{overview.note}</p><div className="mt-3 flex flex-wrap gap-2">{overview.totals.map(total => <span key={total.status} className="rounded-full border border-border px-3 py-1 text-xs">{SHIPMENT_EMAIL_LABELS[total.status]}: {total.count}</span>)}</div>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">Order</th><th className="p-2">Email result</th><th className="p-2">Attempts</th><th className="p-2">Detail</th><th className="p-2">Updated</th></tr></thead><tbody>{overview.jobs.map(job => <tr key={job.id} className="border-t border-border"><td className="p-2 font-mono">{job.ordernumber}</td><td className="p-2">{SHIPMENT_EMAIL_LABELS[job.status]}</td><td className="p-2">{job.attempts}/3</td><td className="p-2">{job.last_code?.replace(/_/g, ' ') || 'Waiting'}</td><td className="whitespace-nowrap p-2">{new Date(job.updated_at).toLocaleString()}</td></tr>)}</tbody></table></div>
      {!overview.jobs.length && <p className="mt-3 text-sm text-muted-foreground">No shipment notification jobs have been recorded.</p>}<p className="mt-3 text-xs text-muted-foreground">Latest {overview.jobs.length} jobs, up to {overview.jobLimit}. Status totals cover all recorded jobs. For unknown results, inspect the provider before taking further action.</p>
    </section>}
  </div>
}
