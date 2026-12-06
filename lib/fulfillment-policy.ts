import { z } from 'zod'

export const SHIPMENT_CARRIERS = ['UPS', 'FedEx', 'USPS', 'DHL', 'Other / freight'] as const
export const SHIPMENT_STATUSES = ['tracking_recorded', 'dispatched', 'in_transit', 'delivered', 'exception'] as const
export type ShipmentStatus = typeof SHIPMENT_STATUSES[number]
export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  tracking_recorded: 'Tracking details recorded', dispatched: 'Dispatch reported by staff',
  in_transit: 'In transit reported by staff', delivered: 'Delivery reported by staff', exception: 'Shipment issue reported by staff',
}
export const shipmentInputSchema = z.object({
  eventId: z.string().uuid(), orderId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  expectedEventId: z.string().uuid().nullable(), carrier: z.enum(SHIPMENT_CARRIERS),
  trackingNumber: z.string().trim().min(3).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/),
  shipmentStatus: z.enum(SHIPMENT_STATUSES).default('tracking_recorded'),
  customerNote: z.string().trim().max(500).default(''),
}).strict()
export type ShipmentInput = z.input<typeof shipmentInputSchema>
export type Shipment = {
  eventId: string; carrier: string; trackingNumber: string; shipmentStatus: ShipmentStatus;
  customerNote: string; recordedAt: string; evidence: 'manual_staff_entry';
}
export interface FulfillmentOrder {
  id: string; orderNumber: string; orderStatus: string; customerName: string | null; shipment: Shipment | null
}
export type ShipmentEmailStatus = 'held' | 'queued' | 'sending' | 'retry_pending' | 'accepted' | 'failed' | 'needs_review' | 'cancelled'
export const SHIPMENT_EMAIL_LABELS: Record<ShipmentEmailStatus, string> = {
  held: 'Held: Auto mode was off', queued: 'Queued', sending: 'Sending', retry_pending: 'Waiting for a bounded retry',
  accepted: 'Accepted by email provider', failed: 'Not sent', needs_review: 'Send result unknown: review required', cancelled: 'Superseded or cancelled',
}
export function shipmentTrackingUrl(carrier: string, number: string): string | null {
  const encoded = encodeURIComponent(number)
  if (carrier === 'UPS') return `https://www.ups.com/track?tracknum=${encoded}`
  if (carrier === 'FedEx') return `https://www.fedex.com/fedextrack/?trknbr=${encoded}`
  if (carrier === 'USPS') return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encoded}`
  if (carrier === 'DHL') return `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${encoded}`
  return null
}
