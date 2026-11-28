import { isSameOriginRequest } from '@/lib/request-origin'
import { getAdminSession } from '@/lib/admin-auth'
import { CommunicationsError, getCommunicationsConfiguration, readCommunicationsIndex } from '@/lib/admin-communications'
import { communicationsReadSchema } from '@/lib/communications-policy'

export const runtime = 'nodejs'
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
function failure(error: unknown) {
  return Response.json({ error: error instanceof CommunicationsError ? error.message : 'Communications configuration could not be checked.' }, { status: error instanceof CommunicationsError ? error.status : 503, headers })
}
export async function GET() {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    return Response.json(await getCommunicationsConfiguration(), { headers })
  } catch (error) { return failure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    if (!isSameOriginRequest(request)) return Response.json({ error: 'Invalid origin' }, { status: 403, headers })
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return Response.json({ error: 'Send a JSON index request.' }, { status: 415, headers })
    if (Number(request.headers.get('content-length')) > 2048) return Response.json({ error: 'Request is too large.' }, { status: 413, headers })
    const reader = request.body?.getReader(), decoder = new TextDecoder()
    let raw = '', bytes = 0
    if (reader) for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 2048) { await reader.cancel(); return Response.json({ error: 'Request is too large.' }, { status: 413, headers }) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let input: unknown
    try { input = JSON.parse(raw) } catch { return Response.json({ error: 'Invalid JSON.' }, { status: 400, headers }) }
    const parsed = communicationsReadSchema.safeParse(input)
    if (!parsed.success) return Response.json({ error: 'Only an index section and optional page cursor are accepted.' }, { status: 400, headers })
    return Response.json(await readCommunicationsIndex(parsed.data), { headers })
  } catch (error) { return failure(error) }
}
