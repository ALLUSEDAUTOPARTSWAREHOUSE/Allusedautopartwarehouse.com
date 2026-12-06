import { isSameOriginRequest } from '@/lib/request-origin'
import { FulfillmentError } from '@/lib/fulfillment'

export const fulfillmentHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export function fulfillmentFailure(error: unknown) {
  return Response.json({ error: error instanceof FulfillmentError ? error.message : 'Shipment data is temporarily unavailable.', code: error instanceof FulfillmentError ? error.code : 'SHIPMENT_UNAVAILABLE' }, { status: error instanceof FulfillmentError ? error.status : 503, headers: fulfillmentHeaders })
}
export async function readFulfillmentBody(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new FulfillmentError('Invalid origin.', 403)
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new FulfillmentError('Send a JSON request.', 415)
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', bytes = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 4096) { await reader.cancel(); throw new FulfillmentError('The shipment request is too large.', 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return JSON.parse(raw) } catch { throw new FulfillmentError('Invalid JSON.', 400) }
}
