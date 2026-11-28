import { createHash, timingSafeEqual } from 'node:crypto'
import { processShipmentOutbox } from '@/lib/fulfillment'
import { fulfillmentFailure, fulfillmentHeaders } from '@/lib/fulfillment-http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300
const digest = (text: string) => createHash('sha256').update(text).digest()
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: fulfillmentHeaders })
  try { return Response.json(await processShipmentOutbox(10), { headers: fulfillmentHeaders }) } catch (error) { return fulfillmentFailure(error) }
}
