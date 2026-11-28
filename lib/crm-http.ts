import 'server-only'
import { isSameOriginRequest } from '@/lib/request-origin'
import { CrmError } from '@/lib/crm'

export const crmResponseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export async function readCrmJson(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new CrmError('Invalid origin.', 403, 'INVALID_ORIGIN')
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new CrmError('Send JSON request data.', 415, 'JSON_REQUIRED')
  if (Number(request.headers.get('content-length')) > 16384) throw new CrmError('The CRM request is too large.', 413, 'REQUEST_TOO_LARGE')
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let text = '', bytes = 0
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 16384) { await reader.cancel(); throw new CrmError('The CRM request is too large.', 413, 'REQUEST_TOO_LARGE') }
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
    } catch (error) {
      if (error instanceof CrmError) throw error
      throw new CrmError('The CRM request body could not be read.')
    }
  }
  try { return JSON.parse(text) } catch { throw new CrmError('Invalid JSON request.') }
}
export function crmErrorResponse(error: unknown) {
  if (error instanceof CrmError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: crmResponseHeaders })
  return Response.json({ error: 'CRM data is unavailable. Refresh the workspace before retrying.' }, { status: 503, headers: crmResponseHeaders })
}
