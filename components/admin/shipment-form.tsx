'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { SHIPMENT_CARRIERS, SHIPMENT_STATUSES, SHIPMENT_STATUS_LABELS, SHIPMENT_EMAIL_LABELS, type Shipment, type ShipmentEmailStatus } from '@/lib/fulfillment-policy'
import { ShipmentTimeline } from '@/components/customer/shipment-timeline'

export function ShipmentForm({ orderId, orderNumber }: { orderId: string; orderNumber: string }) {
  const id = useId(), pending = useRef<{ key: string; eventId: string } | null>(null)
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false)
  const [history, setHistory] = useState<Shipment[]>([]), [current, setCurrent] = useState<Shipment | null>(null)
  const [carrier, setCarrier] = useState<string>('UPS'), [tracking, setTracking] = useState('')
  const [status, setStatus] = useState<Shipment['shipmentStatus']>('tracking_recorded'), [note, setNote] = useState('')
  const [error, setError] = useState(''), [message, setMessage] = useState('')
  const load = useCallback(async () => {
    setBusy(true); setError('')
    try {
      const response = await fetch(`/api/fulfillment?orderId=${encodeURIComponent(orderId)}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'The latest shipment could not be loaded.')
      const saved = data.current as Shipment | null
      setHistory(data.history); setCurrent(saved); setCarrier(saved?.carrier || 'UPS'); setTracking(saved?.trackingNumber || '')
      setStatus(saved?.shipmentStatus || 'tracking_recorded'); setNote(saved?.customerNote || ''); setLoaded(true)
    } catch (cause) { setLoaded(false); setError(cause instanceof Error ? cause.message : 'The shipment could not be loaded.') }
    finally { setBusy(false) }
  }, [orderId])
  useEffect(() => { if (open) void load() }, [open, load])
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    const input = { orderId, expectedEventId: current?.eventId ?? null, carrier, trackingNumber: tracking, shipmentStatus: status, customerNote: note }
    const key = JSON.stringify(input)
    if (pending.current?.key !== key) pending.current = { key, eventId: crypto.randomUUID() }
    try {
      const response = await fetch('/api/fulfillment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, eventId: pending.current.eventId }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'The tracking save could not be confirmed. Retry the same request or refresh the timeline.')
      pending.current = null
      const emailStatus = data.emailStatus as ShipmentEmailStatus | undefined
      setMessage(data.unchanged ? 'The same details are already saved. No duplicate notification was created.' : data.duplicate ? 'Your original save was confirmed. No duplicate notification was created.' : `Saved to the customer shipment timeline.${emailStatus ? ` Email: ${SHIPMENT_EMAIL_LABELS[emailStatus]}.` : ''}`)
      await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The save could not be confirmed. Refresh before changing the request.') }
    finally { setBusy(false) }
  }
  return <section className="mt-4 rounded-xl border border-border p-4">
    <button type="button" className="font-semibold text-primary underline" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(value => !value)}>{open ? 'Close shipment tracking' : `Open shipment tracking · ${orderNumber}`}</button>
    {open && <div id={`${id}-panel`} className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">Enter the tracking number and what your team has confirmed. This publishes a manual shipment update to the customer. The order’s payment status stays separate. Automatic email follows the admin Auto mode setting.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
      <button type="button" className="text-sm text-primary underline" disabled={busy} onClick={() => void load()}>Refresh saved shipment</button>
      {loaded && <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label htmlFor={`${id}-carrier`} className="text-sm">Carrier<select id={`${id}-carrier`} value={carrier} onChange={event => setCarrier(event.target.value)} className="mt-1 w-full rounded-md border border-border bg-background p-2">{SHIPMENT_CARRIERS.map(value => <option key={value}>{value}</option>)}</select></label>
        <label htmlFor={`${id}-tracking`} className="text-sm">Tracking number<input id={`${id}-tracking`} value={tracking} onChange={event => setTracking(event.target.value)} minLength={3} maxLength={100} required className="mt-1 w-full rounded-md border border-border bg-background p-2" /></label>
        <label htmlFor={`${id}-status`} className="text-sm sm:col-span-2">Manual shipment update<select id={`${id}-status`} value={status} onChange={event => setStatus(event.target.value as Shipment['shipmentStatus'])} className="mt-1 w-full rounded-md border border-border bg-background p-2">{SHIPMENT_STATUSES.map(value => <option key={value} value={value}>{SHIPMENT_STATUS_LABELS[value]}</option>)}</select></label>
        <label htmlFor={`${id}-note`} className="text-sm sm:col-span-2">Note visible to the customer<textarea id={`${id}-note`} value={note} onChange={event => setNote(event.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-md border border-border bg-background p-2" /></label>
        <button disabled={busy} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : 'Save customer shipment update'}</button>
      </form>}
      {loaded && <ShipmentTimeline history={history} />}
    </div>}
  </section>
}
