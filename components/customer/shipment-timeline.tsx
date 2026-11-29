import { SHIPMENT_STATUS_LABELS, shipmentTrackingUrl, type Shipment } from '@/lib/fulfillment-policy'

export function ShipmentTimeline({ history, available = true }: { history: Shipment[]; available?: boolean }) {
  if (!available) return <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">Shipment history is temporarily unavailable. This does not mean that no tracking information has been recorded.</p>
  if (!history.length) return <p className="text-sm text-muted-foreground">No shipment tracking has been recorded for this order.</p>
  return <section className="rounded-xl border border-border p-4" aria-label="Shipment timeline">
    <h3 className="font-semibold">Shipment tracking</h3><p className="mt-1 text-xs text-muted-foreground">Updates entered by the AUAPW team. These entries are not live carrier scans or independent delivery confirmation.</p>
    <ol className="mt-4 space-y-4">{history.map((entry, index) => {
      const link = shipmentTrackingUrl(entry.carrier, entry.trackingNumber)
      return <li key={entry.eventId} className="border-l-2 border-primary/30 pl-3">
        <p className="text-sm font-medium">{index === 0 ? 'Latest: ' : ''}{SHIPMENT_STATUS_LABELS[entry.shipmentStatus] || 'Shipment update recorded'}</p>
        <p className="mt-1 break-all text-sm">{entry.carrier} · {link ? <a className="text-primary underline" href={link} target="_blank" rel="noopener noreferrer">{entry.trackingNumber}</a> : entry.trackingNumber}</p>
        <p className="mt-1 text-xs text-muted-foreground">{new Date(entry.recordedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC · Manual entry</p>
        {entry.customerNote && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{entry.customerNote}</p>}
      </li>
    })}</ol><p className="mt-3 text-xs text-muted-foreground">Latest {history.length} saved update{history.length === 1 ? '' : 's'}, up to 20 per order.</p>
  </section>
}
