import { isSameOriginRequest } from '@/lib/request-origin'
import { OrderOperationsError } from '@/lib/order-operations'
import { PortalAccessError } from '@/lib/portal-employee'

export const orderOperationsHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export function orderOperationsFailure(error: unknown) {
  const known = error instanceof OrderOperationsError || error instanceof PortalAccessError
  return Response.json({ error: known ? error.message : 'Order operations are temporarily unavailable.', code: known ? error.code : 'OPERATIONS_UNAVAILABLE' }, { status: known ? error.status : 503, headers: orderOperationsHeaders })
}
export async function readOrderOperationsBody(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new OrderOperationsError('Invalid origin.', 403, 'INVALID_ORIGIN')
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new OrderOperationsError('Send a JSON request.', 415)
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', bytes = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 65536) { await reader.cancel(); throw new OrderOperationsError('The operation request is too large.', 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return JSON.parse(raw) } catch { throw new OrderOperationsError('Invalid JSON.', 400) }
}
export function orderOperationsQuery(params: URLSearchParams) {
  const result: Record<string, string> = {}
  for (const [key, value] of params) {
    if (key in result) throw new OrderOperationsError('Provide each operations filter once.')
    result[key] = value
  }
  return result
}
