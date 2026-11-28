import { decodeVin, VinDecodeError } from '@/lib/vin-decoder'
import { isSameOriginRequest } from '@/lib/request-origin'

export const maxDuration = 15
const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
async function readBody(request: Request) {
  if (!isSameOriginRequest(request)) throw new VinDecodeError('Invalid request origin.', 403, 'INVALID_ORIGIN')
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') throw new VinDecodeError('Send a JSON request.', 415, 'INVALID_CONTENT_TYPE')
  const length = request.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > 1024)) throw new VinDecodeError('The VIN request is too large.', 413, 'REQUEST_TOO_LARGE')
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = '', size = 0
  if (reader) try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 1024) { await reader.cancel(); throw new VinDecodeError('The VIN request is too large.', 413, 'REQUEST_TOO_LARGE') }
      raw += decoder.decode(value, { stream: true })
    }
  } finally { reader.releaseLock() }
  raw += decoder.decode()
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { throw new VinDecodeError('Invalid JSON.', 400, 'INVALID_REQUEST') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length !== 1 || !('vin' in parsed)) throw new VinDecodeError('Send one VIN only.', 400, 'INVALID_REQUEST')
  return parsed.vin
}

export async function POST(request: Request) {
  try {
    return Response.json(await decodeVin(await readBody(request), request.signal), { headers })
  } catch (error) {
    const known = error instanceof VinDecodeError
    return Response.json({ error: known ? error.message : 'Vehicle information is temporarily unavailable.', code: known ? error.code : 'VIN_UNAVAILABLE', decoded: false, ...(known && error.code === 'VIN_PARTIAL' ? { partial: true } : {}) }, { status: known ? error.status : 503, headers })
  }
}
