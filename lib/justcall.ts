import { justCallNumber } from '@/lib/justcall-dialer'

const CALLS_URL = 'https://api.justcall.io/v2.1/calls'
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const PER_PAGE = 100

export type JustCallCredentials = { apiKey: string; apiSecret: string }
export type JustCallErrorCode = 'forbidden' | 'rate_limited' | 'unavailable'
export class JustCallError extends Error {
  constructor(readonly code: JustCallErrorCode, message: string) { super(message); this.name = 'JustCallError' }
}
/** One call as JustCall reports it, reduced to the fields the CRM keeps. Notes, recordings and transcripts are left out. */
export interface JustCallCall {
  id: string
  contactNumber: string | null
  direction: 'incoming' | 'outgoing' | null
  callType: string | null
  disposition: string | null
  agentName: string | null
  agentEmail: string | null
  lineNumber: string | null
  calledAt: string | null
  durationSeconds: number | null
}
type JsonObject = Record<string, unknown>
const object = (value: unknown): JsonObject | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null
const text = (value: unknown, limit: number) => typeof value === 'string' && value.trim() ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : null
const usable = (value: string | undefined) => Boolean(value?.trim() && value.length <= 2048 && !/[\r\n\u0000]/.test(value))

export function justCallCredentials(env: Record<string, string | undefined>): JustCallCredentials | null {
  return usable(env.JUSTCALL_API_KEY) && usable(env.JUSTCALL_API_SECRET) ? { apiKey: env.JUSTCALL_API_KEY!.trim(), apiSecret: env.JUSTCALL_API_SECRET!.trim() } : null
}

export function justCallCall(value: unknown): JustCallCall {
  const row = object(value)
  const id = typeof row?.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0 ? String(row.id) : typeof row?.id === 'string' && /^[1-9]\d{0,19}$/.test(row.id) ? row.id : null
  if (!row || !id) throw new JustCallError('unavailable', 'JustCall returned a call without its call ID, so the history could not be verified.')
  const info = object(row.call_info), duration = object(row.call_duration)
  const date = text(row.call_date, 10), time = text(row.call_time, 8)
  // call_date/call_time are documented as UTC; the *_user_* variants are in the agent's time zone.
  const stamp = date && time && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}:\d{2}$/.test(time) ? `${date}T${time}Z` : null
  const direction = text(info?.direction, 20)?.toLowerCase()
  const seconds = duration?.total_duration
  return {
    id, contactNumber: justCallNumber(text(row.contact_number, 40)),
    direction: direction === 'incoming' || direction === 'outgoing' ? direction : null,
    callType: text(info?.type, 80), disposition: text(info?.disposition, 200),
    agentName: text(row.agent_name, 120), agentEmail: text(row.agent_email, 254)?.toLowerCase() ?? null, lineNumber: text(row.justcall_number, 40),
    calledAt: stamp && Number.isFinite(Date.parse(stamp)) ? stamp : null,
    durationSeconds: typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null,
  }
}

async function readJson(response: Response): Promise<JsonObject> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403) throw new JustCallError('forbidden', 'JustCall rejected the API credentials. Check the API key, secret and plan in JustCall.')
    if (response.status === 429) throw new JustCallError('rate_limited', 'JustCall rate limit reached. Wait a minute before syncing again.')
    throw new JustCallError('unavailable', `JustCall could not return call history (HTTP ${response.status}).`)
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    await response.body?.cancel().catch(() => undefined)
    throw new JustCallError('unavailable', 'JustCall returned an unsupported response.')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new JustCallError('unavailable', 'JustCall returned an empty response.')
  const decoder = new TextDecoder()
  let raw = '', bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new JustCallError('unavailable', 'JustCall returned more data than expected.') }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  let body: JsonObject | null
  try { body = object(JSON.parse(raw)) } catch { body = null }
  if (!body || !Array.isArray(body.data) || body.data.length > PER_PAGE || body.status === 'error' || body.status === 'fail' || body.error) throw new JustCallError('unavailable', 'JustCall returned an unrecognized call list.')
  return body
}

/** The next page's position, or null when JustCall says there is none. Any link we cannot read counts as an incomplete history. */
function nextPage(body: JsonObject): { page: string; last: string | null } | null | 'unknown' {
  if (body.next_page_link === null || body.next_page_link === undefined || body.next_page_link === '') return null
  if (typeof body.next_page_link !== 'string') return 'unknown'
  try {
    const next = new URL(body.next_page_link), base = new URL(CALLS_URL)
    const page = next.searchParams.get('page'), last = next.searchParams.get('last_call_id_fetched')
    if (next.origin !== base.origin || next.pathname !== base.pathname || !page || !/^[1-9]\d{0,4}$/.test(page) || (last !== null && !/^\d{1,20}$/.test(last))) return 'unknown'
    return { page, last }
  } catch { return 'unknown' }
}

/**
 * Reads the most recent calls JustCall holds for one customer number (JustCall keeps about three months).
 * `complete` is false when more pages exist than `maxPages` allows or a page link could not be followed.
 */
export async function listJustCallCallsForNumber(options: { credentials: JustCallCredentials; number: string; fetcher?: typeof fetch; maxPages?: number }): Promise<{ calls: JustCallCall[]; complete: boolean }> {
  const fetcher = options.fetcher ?? fetch, maxPages = options.maxPages ?? 2, calls: JustCallCall[] = []
  if (!/^[1-9]\d{10,14}$/.test(options.number)) throw new JustCallError('unavailable', 'The phone number is not in a format JustCall can search.')
  let position: { page: string; last: string | null } | null = { page: '1', last: null }
  for (let fetched = 0; position && fetched < maxPages; fetched++) {
    const url = new URL(CALLS_URL)
    url.search = new URLSearchParams({ contact_number: options.number, per_page: String(PER_PAGE), page: position.page, sort: 'id', order: 'desc', fetch_ai_data: 'false', fetch_queue_data: 'false' }).toString()
    if (position.last) url.searchParams.set('last_call_id_fetched', position.last)
    let response: Response
    try {
      response = await fetcher(url, { method: 'GET', headers: { Authorization: `${options.credentials.apiKey}:${options.credentials.apiSecret}`, Accept: 'application/json' }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) })
    } catch { throw new JustCallError('unavailable', 'JustCall could not be reached. Try the sync again.') }
    const body = await readJson(response)
    calls.push(...(body.data as unknown[]).map(justCallCall))
    const next = nextPage(body)
    if (next === 'unknown') return { calls, complete: false }
    position = next
  }
  return { calls, complete: position === null }
}
