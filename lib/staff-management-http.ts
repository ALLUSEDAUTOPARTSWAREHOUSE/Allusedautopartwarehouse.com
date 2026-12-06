import 'server-only'
import { isSameOriginRequest } from '@/lib/request-origin'
import { StaffManagementError } from '@/lib/staff-management'

export const staffResponseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }

export async function readStaffManagementJson<T>(request: Request, schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, options: { optionalBody?: boolean; maxBytes?: number; invalidMessage?: string } = {}): Promise<T> {
  if (!isSameOriginRequest(request)) throw new StaffManagementError('Invalid origin.', 403, 'INVALID_ORIGIN')
  const maximum = options.maxBytes || 16_384
  if (Number(request.headers.get('content-length')) > maximum) throw new StaffManagementError('The request is too large.', 413, 'REQUEST_TOO_LARGE')
  const reader = request.body?.getReader()
  let text = '', bytes = 0
  if (reader) {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new StaffManagementError('Send JSON request data.', 415, 'JSON_REQUIRED')
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > maximum) { await reader.cancel(); throw new StaffManagementError('The request is too large.', 413, 'REQUEST_TOO_LARGE') }
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
    } catch (error) {
      if (error instanceof StaffManagementError) throw error
      throw new StaffManagementError('The request body could not be read.', 400, 'INVALID_JSON')
    }
  }
  let raw: unknown
  try { raw = text ? JSON.parse(text) : options.optionalBody ? {} : null } catch { throw new StaffManagementError('Invalid JSON request.', 400, 'INVALID_JSON') }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new StaffManagementError(options.invalidMessage || 'The request contains missing, unsupported, or invalid fields. Explicit confirmation is required when granting all access.', 400, 'INVALID_STAFF_REQUEST')
  return parsed.data
}

export function staffErrorResponse(error: unknown) {
  if (error instanceof StaffManagementError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: staffResponseHeaders })
  return Response.json({ error: 'Staff management is unavailable. Refresh the directory before retrying.' }, { status: 503, headers: staffResponseHeaders })
}
