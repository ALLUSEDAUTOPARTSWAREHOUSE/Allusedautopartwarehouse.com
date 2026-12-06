import { after } from 'next/server'
import { getAdminSession } from '@/lib/admin-auth'
import { getStaffSession } from '@/lib/staff-auth'
import { getFulfillmentOrder, listFulfillmentOrders, processShipmentOutbox, saveShipment } from '@/lib/fulfillment'
import { fulfillmentFailure, fulfillmentHeaders, readFulfillmentBody } from '@/lib/fulfillment-http'

export const runtime = 'nodejs'
export const maxDuration = 60
export async function GET(request: Request) {
  try {
    const url = new URL(request.url), orderId = url.searchParams.get('orderId')
    const result = orderId !== null ? await getFulfillmentOrder(orderId) : await listFulfillmentOrders(url.searchParams.get('q') || '', Number(url.searchParams.get('page') || 1))
    return Response.json(result, { headers: fulfillmentHeaders })
  } catch (error) { return fulfillmentFailure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession() && !await getStaffSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: fulfillmentHeaders })
    const result = await saveShipment(await readFulfillmentBody(request))
    if ('emailStatus' in result && result.emailStatus === 'queued') after(async () => {
      try { await processShipmentOutbox(1, result.shipment.eventId) } catch { console.error('[fulfillment] Background notification processing was not confirmed; inspect the durable outbox.') }
    })
    return Response.json(result, { headers: fulfillmentHeaders })
  } catch (error) { return fulfillmentFailure(error) }
}
