import 'server-only'
import { isSameOriginRequest } from '@/lib/request-origin'
import { WorkRoutingError } from '@/lib/work-routing'

export const workRoutingHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export async function readWorkRoutingJson(request: Request): Promise<unknown> {
  if (!isSameOriginRequest(request)) throw new WorkRoutingError('Invalid origin.', 403, 'INVALID_ORIGIN')
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new WorkRoutingError('Send JSON request data.', 415, 'JSON_REQUIRED')
  if (Number(request.headers.get('content-length')) > 8192) throw new WorkRoutingError('The work request is too large.', 413, 'REQUEST_TOO_LARGE')
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let text = '', bytes = 0
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 8192) { await reader.cancel(); throw new WorkRoutingError('The work request is too large.', 413, 'REQUEST_TOO_LARGE') }
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
    } catch (error) {
      if (error instanceof WorkRoutingError) throw error
      throw new WorkRoutingError('The request body could not be read.')
    }
  }
  try { return JSON.parse(text) } catch { throw new WorkRoutingError('Invalid JSON request.') }
}
export function workRoutingFailure(error: unknown) {
  if (error instanceof WorkRoutingError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: workRoutingHeaders })
  return Response.json({ error: 'Work availability or assignment is unavailable. Refresh before retrying.' }, { status: 503, headers: workRoutingHeaders })
}
