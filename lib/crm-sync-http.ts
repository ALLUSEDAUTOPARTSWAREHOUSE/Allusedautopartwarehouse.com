import 'server-only'
import { isSameOriginRequest } from '@/lib/request-origin'
import { PortalAccessError } from '@/lib/portal-employee'
import { CrmSyncError } from '@/lib/crm-sync'
export const crmSyncHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export async function readCrmSyncJson(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new CrmSyncError('Invalid origin.', 403, 'INVALID_ORIGIN')
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new CrmSyncError('Send JSON request data.', 415, 'JSON_REQUIRED')
  if (Number(request.headers.get('content-length')) > 4096) throw new CrmSyncError('The matching request is too large.', 413, 'REQUEST_TOO_LARGE')
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let body = '', size = 0
  if (reader) {
    try {
      for (;;) {
        const next = await reader.read(); if (next.done) break
        size += next.value.byteLength
        if (size > 4096) { await reader.cancel(); throw new CrmSyncError('The matching request is too large.', 413, 'REQUEST_TOO_LARGE') }
        body += decoder.decode(next.value, { stream: true })
      }
      body += decoder.decode()
    } catch (error) { if (error instanceof CrmSyncError) throw error; throw new CrmSyncError('The request body could not be read.', 400, 'INVALID_JSON') }
  }
  try { return JSON.parse(body) } catch { throw new CrmSyncError('Invalid JSON request.', 400, 'INVALID_JSON') }
}
export function crmSyncErrorResponse(error: unknown) {
  if (error instanceof CrmSyncError || error instanceof PortalAccessError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: crmSyncHeaders })
  return Response.json({ error: 'CRM matching is unavailable. Refresh the same request before retrying.', code: 'CRM_SYNC_UNAVAILABLE' }, { status: 503, headers: crmSyncHeaders })
}
