import 'server-only'
import { getAdminSession } from '@/lib/admin-auth'
import { communicationsReadSchema, type CallIndexItem, type CommunicationsConfiguration, type CommunicationsIndex, type CommunicationsReadInput, type CommunicationsSection, type EmailDomainItem, type EmailIndexItem } from '@/lib/communications-policy'

const PAGE_SIZE = 20
const MAX_RESPONSE_BYTES = 1024 * 1024
const JUSTCALL_BASE = 'https://api.justcall.io/v2.1/calls'
const RESEND_BASE = 'https://api.resend.com'
type Environment = Record<string, string | undefined>
type JsonObject = Record<string, unknown>
type Dependencies = {
  session: () => Promise<{ email: string } | null>
  environment?: () => Environment
  fetcher?: typeof fetch
  now?: () => Date
}
export class CommunicationsError extends Error {
  constructor(message: string, readonly status = 400) { super(message); this.name = 'CommunicationsError' }
}
class ProviderError extends Error {
  constructor(readonly status: CommunicationsIndex['status'], message: string) { super(message) }
}
const object = (value: unknown): JsonObject | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null
const text = (value: unknown, limit = 200) => typeof value === 'string' && value.trim() ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : null
const id = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : typeof value === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(value) ? value : null
const present = (value: string | undefined) => Boolean(value?.trim())
const safeCredential = (value: string | undefined) => Boolean(value?.trim() && value.length <= 2048 && !/[\r\n\u0000]/.test(value))

function senderConfiguration(env: Environment) {
  const explicit = env.EMAIL_FROM?.trim()
  const domain = env.RESEND_EMAIL_DOMAIN?.trim()
  const sender = explicit || (domain ? `AUAPW Website <notifications@${domain}>` : 'AUAPW Website <onboarding@resend.dev>')
  const address = sender.includes('<') ? sender.match(/^[^<>\r\n]{1,120}<([^<>]+)>$/)?.[1]?.trim() : sender
  const valid = Boolean(address && address.length <= 254 && /^[^\s<>@]+@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(address))
  const senderDomain = valid ? address!.split('@')[1].toLowerCase() : null
  const mode: 'custom' | 'test' | 'invalid' = !valid ? 'invalid' : senderDomain === 'resend.dev' ? 'test' : 'custom'
  return { sender: valid ? sender : null, senderDomain, mode }
}

/** Bounded JSON parsing also prevents a provider error page/body from reaching the browser. */
async function providerJson(response: Response): Promise<JsonObject> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403) throw new ProviderError('forbidden', 'Provider access was rejected. Check the configured credentials, API permissions and account plan in the provider dashboard.')
    if (response.status === 429) throw new ProviderError('rate_limited', 'The provider rate limit was reached. Wait before checking this section again.')
    throw new ProviderError('unavailable', `The provider could not return this index (HTTP ${response.status}). No complete result is available.`)
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json') || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw new ProviderError('unavailable', 'The provider returned an unsupported response. No records were indexed.')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new ProviderError('unavailable', 'The provider returned no readable result.')
  const decoder = new TextDecoder()
  let raw = '', bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new ProviderError('unavailable', 'The provider response exceeded the safe index size. No complete result is available.') }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { throw new ProviderError('unavailable', 'The provider returned invalid JSON. No records were indexed.') }
  const body = object(parsed)
  if (!body || !Array.isArray(body.data) || body.data.length > 100 || body.status === 'error' || body.status === 'fail' || body.status === false || body.error) throw new ProviderError('unavailable', 'The provider returned an unrecognized index. It cannot be reported as an empty result.')
  return body
}

function callProjection(value: unknown): CallIndexItem {
  const row = object(value), recordId = id(row?.id) || id(row?.call_sid)
  if (!row || !recordId) throw new ProviderError('unavailable', 'A provider call is missing its exact ID. No complete index can be confirmed.')
  const info = object(row.call_info), duration = object(row.call_duration)
  const date = text(row.call_date, 10), time = text(row.call_time, 8)
  const timestamp = date && time && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}:\d{2}$/.test(time) ? `${date}T${time}Z` : null
  return {
    id: recordId, dateTimeUtc: timestamp && Number.isFinite(Date.parse(timestamp)) ? timestamp : null,
    contactName: text(row.contact_name, 120), contactNumber: text(row.contact_number, 40),
    agentName: text(row.agent_name, 120), agentId: id(row.agent_id), lineNumber: text(row.justcall_number, 40),
    direction: text(info?.direction, 30), outcome: text(info?.type, 80), disposition: text(info?.disposition, 200),
    durationSeconds: typeof duration?.total_duration === 'number' && Number.isFinite(duration.total_duration) && duration.total_duration >= 0 ? duration.total_duration : null,
  }
}
function emailProjection(value: unknown, received: boolean): EmailIndexItem {
  const row = object(value), recordId = id(row?.id)
  if (!row || !recordId) throw new ProviderError('unavailable', 'A provider email is missing its exact ID. No complete index can be confirmed.')
  return {
    id: recordId, from: text(row.from, 254), to: Array.isArray(row.to) ? row.to.map(value => text(value, 254)).filter((value): value is string => value !== null).slice(0, 50) : [],
    subject: text(row.subject, 300), createdAt: text(row.created_at, 80), lastEvent: received ? 'received' : text(row.last_event, 80),
  }
}
function domainProjection(value: unknown, senderDomain: string | null): EmailDomainItem {
  const row = object(value), recordId = id(row?.id)
  if (!row || !recordId) throw new ProviderError('unavailable', 'A provider domain is missing its exact ID. No complete index can be confirmed.')
  const capabilities = object(row.capabilities), name = text(row.name, 254)
  return { id: recordId, name, status: text(row.status, 80), sending: text(capabilities?.sending, 30), receiving: text(capabilities?.receiving, 30), matchesSender: Boolean(senderDomain && name?.toLowerCase() === senderDomain) }
}
function callsUrl(cursor?: string) {
  const url = new URL(JUSTCALL_BASE)
  url.search = new URLSearchParams({ per_page: String(PAGE_SIZE), sort: 'id', order: 'desc', fetch_ai_data: 'false', fetch_queue_data: 'false' }).toString()
  if (cursor) {
    const match = /^jc:([1-9]\d{0,4}):(\d{1,20}|-)$/.exec(cursor)
    if (!match) throw new CommunicationsError('Invalid JustCall page cursor.')
    url.searchParams.set('page', match[1])
    if (match[2] !== '-') url.searchParams.set('last_call_id_fetched', match[2])
  }
  return url
}
function callPagination(body: JsonObject) {
  if (body.next_page_link === null || body.next_page_link === '') return { hasMore: false, nextCursor: null }
  if (typeof body.next_page_link !== 'string') return { hasMore: null, nextCursor: null }
  try {
    const next = new URL(body.next_page_link)
    const page = next.searchParams.get('page'), last = next.searchParams.get('last_call_id_fetched') || '-'
    if (next.origin !== new URL(JUSTCALL_BASE).origin || next.pathname !== new URL(JUSTCALL_BASE).pathname || next.username || next.password || !page || !/^[1-9]\d{0,4}$/.test(page) || !/^(\d{1,20}|-)$/.test(last)) return { hasMore: null, nextCursor: null }
    return { hasMore: true, nextCursor: `jc:${page}:${last}` }
  } catch { return { hasMore: null, nextCursor: null } }
}

export function createAdminCommunicationsService(deps: Dependencies) {
  const env = deps.environment || (() => process.env), fetcher = deps.fetcher || fetch, now = deps.now || (() => new Date())
  async function authorize() {
    let session
    try { session = await deps.session() } catch { throw new CommunicationsError('Administrator access could not be verified.', 503) }
    if (!session?.email) throw new CommunicationsError('Administrator sign-in is required.', 401)
  }
  async function getConfiguration(): Promise<CommunicationsConfiguration> {
    await authorize()
    const settings = env(), sender = senderConfiguration(settings)
    return {
      checkedAt: now().toISOString(), setupUrl: 'https://vercel.com/teamauapw/allusedautopartswarehouse.com/settings/environment-variables',
      justcall: {
        configured: safeCredential(settings.JUSTCALL_API_KEY) && safeCredential(settings.JUSTCALL_API_SECRET),
        credentials: ['JUSTCALL_API_KEY', 'JUSTCALL_API_SECRET'].map(name => ({ name, set: present(settings[name]) })),
        dashboardUrl: 'https://app.justcall.io/', credentialsUrl: 'https://app.justcall.io/app/developersApiCredentials', docsUrl: 'https://developer.justcall.io/reference/authentication',
      },
      email: {
        provider: 'Resend', configured: safeCredential(settings.RESEND_READ_API_KEY || settings.RESEND_API_KEY),
        credentials: ['RESEND_API_KEY', 'RESEND_READ_API_KEY', 'EMAIL_FROM', 'RESEND_EMAIL_DOMAIN', 'ADMIN_RESET_FROM', 'AUAPW_PUBLIC_URL'].map(name => ({ name, set: present(settings[name]) })),
        sender: sender.sender, senderMode: sender.mode, receivingEnabled: settings.RESEND_RECEIVING_ENABLED === 'true',
        dashboardUrl: 'https://resend.com/emails', domainsUrl: 'https://resend.com/domains', docsUrl: 'https://resend.com/docs/dashboard/domains/introduction',
      },
    }
  }
  async function readIndex(input: CommunicationsReadInput): Promise<CommunicationsIndex> {
    await authorize()
    const parsed = communicationsReadSchema.safeParse(input)
    if (!parsed.success) throw new CommunicationsError('Choose a supported communications index and cursor.')
    const { section, cursor } = parsed.data, settings = env(), isCall = section === 'calls'
    const result: CommunicationsIndex = {
      section, status: 'unavailable', checkedAt: now().toISOString(), message: '', items: null,
      pageSize: PAGE_SIZE, hasMore: null, nextCursor: null, sourceUrl: isCall ? 'https://app.justcall.io/' : section === 'domains' ? 'https://resend.com/domains' : 'https://resend.com/emails',
      limitations: isCall
        ? ['This page is a current JustCall API sample, not a complete historical call total. JustCall documents an API history window of three months.', 'Call outcomes are provider records, not payment confirmation. Recordings, transcripts, call notes and AI summaries are not included.']
        : section === 'domains'
          ? ['A verified domain is provider configuration evidence, not proof that an individual email was delivered. Only domains returned on this page are evaluated.']
          : ['This is a page of the configured Resend account, not a Gmail or Outlook mailbox.', 'Provider acceptance, delivery and open events have different meanings. Message bodies and attachments are not included.'],
    }
    let url: URL, authorization: string
    if (isCall) {
      url = callsUrl(cursor)
      if (!safeCredential(settings.JUSTCALL_API_KEY) || !safeCredential(settings.JUSTCALL_API_SECRET)) return { ...result, status: 'not_configured', message: 'Configure JUSTCALL_API_KEY and JUSTCALL_API_SECRET in protected deployment settings.' }
      authorization = `${settings.JUSTCALL_API_KEY!.trim()}:${settings.JUSTCALL_API_SECRET!.trim()}`
    } else {
      if (cursor && !/^[a-zA-Z0-9_-]{1,150}$/.test(cursor)) throw new CommunicationsError('Invalid email page cursor.')
      const key = settings.RESEND_READ_API_KEY || settings.RESEND_API_KEY
      if (!safeCredential(key)) return { ...result, status: 'not_configured', message: 'Configure the Resend API key in protected deployment settings. An optional RESEND_READ_API_KEY can be used for these indexes.' }
      if (section === 'received' && settings.RESEND_RECEIVING_ENABLED !== 'true') return { ...result, status: 'not_enabled', message: 'Receiving is not enabled for this application. Configure Resend receiving for the intended domain, then set RESEND_RECEIVING_ENABLED=true.' }
      const paths: Record<Exclude<CommunicationsSection, 'calls'>, string> = { sent: '/emails', received: '/emails/receiving', domains: '/domains' }
      url = new URL(paths[section], RESEND_BASE)
      url.searchParams.set('limit', String(PAGE_SIZE))
      if (cursor) url.searchParams.set('after', cursor)
      authorization = `Bearer ${key!.trim()}`
    }
    try {
      const response = await fetcher(url, { method: 'GET', headers: { Authorization: authorization, Accept: 'application/json' }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) })
      const body = await providerJson(response), data = body.data as unknown[]
      if (data.length > PAGE_SIZE) throw new ProviderError('unavailable', 'The provider returned more records than the requested page size. No complete page can be confirmed.')
      const sender = senderConfiguration(settings)
      const items = isCall ? data.map(callProjection) : section === 'domains' ? data.map(value => domainProjection(value, sender.senderDomain)) : data.map(value => emailProjection(value, section === 'received'))
      const pagination = isCall ? callPagination(body) : { hasMore: typeof body.has_more === 'boolean' ? body.has_more : null, nextCursor: body.has_more === true && items.length ? items[items.length - 1].id : null }
      return { ...result, ...pagination, items, status: 'ready', checkedAt: now().toISOString(), message: `${items.length} ${section === 'calls' ? 'call' : section === 'domains' ? 'domain' : 'email'} record(s) returned on this page. ${section === 'domains' ? 'Match the configured sender to a verified domain with sending enabled.' : 'No calls or messages were sent by this check.'}` }
    } catch (error) {
      if (error instanceof ProviderError) return { ...result, status: error.status, checkedAt: now().toISOString(), message: error.message }
      return { ...result, checkedAt: now().toISOString(), message: 'The provider connection could not be verified. No complete index is available; check the provider and retry.' }
    }
  }
  return { getConfiguration, readIndex }
}

const communications = createAdminCommunicationsService({ session: getAdminSession })
export const getCommunicationsConfiguration = communications.getConfiguration
export const readCommunicationsIndex = communications.readIndex
