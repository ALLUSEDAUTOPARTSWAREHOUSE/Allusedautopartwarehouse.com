import 'server-only'
import { OperationsRoutingError } from '@/lib/order-operations-routing'
import { PortalAccessError, requirePortalEmployee } from '@/lib/portal-employee'
import { isSameOriginRequest } from '@/lib/request-origin'

export const operationsRoutingHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Origin' }
export function operationsRoutingFailure(error: unknown) {
  if (error instanceof OperationsRoutingError || error instanceof PortalAccessError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: operationsRoutingHeaders })
  return Response.json({ error: 'Operations assignment is unavailable. No assignment result is assumed.' }, { status: 503, headers: operationsRoutingHeaders })
}
export async function readOperationsRoutingRequest(request: Request) {
  await requirePortalEmployee(true)
  if (!isSameOriginRequest(request)) throw new OperationsRoutingError('Use the current portal to assign work.', 403, 'ORIGIN_INVALID')
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) throw new OperationsRoutingError('Use a JSON assignment request.', 415, 'CONTENT_TYPE_INVALID')
  const reader = request.body?.getReader()
  if (!reader) throw new OperationsRoutingError('Choose the assignment action.', 400, 'INVALID_REQUEST')
  const parts: Uint8Array[] = []; let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 1024) { await reader.cancel(); throw new OperationsRoutingError('The assignment request is too large.', 413, 'REQUEST_TOO_LARGE') }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  let body
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw new OperationsRoutingError('Choose the assignment action.', 400, 'INVALID_REQUEST') }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || body.action !== 'sweep') throw new OperationsRoutingError('Choose the bounded assignment action.', 400, 'INVALID_REQUEST')
}
