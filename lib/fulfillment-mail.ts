import 'server-only'
import { createElement } from 'react'
import ShipmentUpdateEmail, { type ShipmentUpdateEmailProps } from '@/emails/shipment-update'
import { sendReactEmail, type MailResult } from '@/lib/mailer'

export type ShipmentEmailSnapshot = ShipmentUpdateEmailProps & { version: 1; recipient: string; from: string }
export function sendShipmentEmail(snapshot: ShipmentEmailSnapshot, idempotencyKey: string): Promise<MailResult> {
  return sendReactEmail({ to: snapshot.recipient, from: snapshot.from, subject: `Shipment update for ${snapshot.orderNumber}`, react: createElement(ShipmentUpdateEmail, snapshot), idempotencyKey })
}
