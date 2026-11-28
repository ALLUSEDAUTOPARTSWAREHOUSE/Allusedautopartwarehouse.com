import 'server-only'
import { marketingCurrencySchema, marketingRangeSchema, moneyToMicros, type MarketingBudgetTarget, type MarketingPlatform, type MarketingProviderConfiguration, type MarketingSpendSnapshot } from '@/lib/marketing-policy'

type Environment = Record<string, string | undefined>
type Json = Record<string, unknown>
type Dependencies = { environment?: () => Environment; fetcher?: typeof fetch; now?: () => Date }
export class MarketingProviderError extends Error {
  constructor(message: string, readonly code = 'PROVIDER_UNAVAILABLE') { super(message); this.name = 'MarketingProviderError' }
}
const object = (value: unknown): Json | null => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : null
const safeString = (value: unknown, limit = 200) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : ''
const credential = (value: string | undefined) => Boolean(value?.trim() && value.length <= 4096 && !/[\r\n\u0000]/.test(value))
const digits = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value)
const micros = (value: unknown) => typeof value === 'string' && /^\d{1,15}$/.test(value) ? BigInt(value).toString() : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : null
const scopeError = () => new MarketingProviderError('The provider returned an unsupported account, currency or budget scope. No budget change was made.', 'UNSUPPORTED_SCOPE')
const SETUP_URL = 'https://vercel.com/teamauapw/allusedautopartswarehouse.com/settings/environment-variables'

export function createMarketingProviderClient(deps: Dependencies = {}) {
  const environment = deps.environment || (() => process.env), fetcher = deps.fetcher || fetch, now = deps.now || (() => new Date())
  function configurations(): MarketingProviderConfiguration[] {
    const env = environment(), googleId = (env.GOOGLE_ADS_CUSTOMER_ID || '').replace(/-/g, ''), metaId = (env.META_AD_ACCOUNT_ID || '').replace(/^act_/, '')
    const googleAuth = credential(env.GOOGLE_ADS_ACCESS_TOKEN) || ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN'].every(name => credential(env[name]))
    return [
      { platform: 'google_ads', accountId: digits(googleId) ? googleId : null, configured: Boolean(digits(googleId) && googleAuth && credential(env.GOOGLE_ADS_DEVELOPER_TOKEN) && /^v\d{2}$/.test(env.GOOGLE_ADS_API_VERSION || 'v26') && (!env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || digits(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, '')))), credentials: ['GOOGLE_ADS_CUSTOMER_ID', 'GOOGLE_ADS_DEVELOPER_TOKEN', 'GOOGLE_ADS_ACCESS_TOKEN', 'GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN', 'GOOGLE_ADS_LOGIN_CUSTOMER_ID'].map(name => ({ name, set: Boolean(env[name]?.trim()) })), dashboardUrl: 'https://ads.google.com/', setupUrl: SETUP_URL },
      { platform: 'meta_ads', accountId: digits(metaId) ? metaId : null, configured: Boolean(digits(metaId) && credential(env.META_ADS_ACCESS_TOKEN) && /^v\d{2}\.0$/.test(env.META_GRAPH_API_VERSION || 'v27.0')), credentials: ['META_AD_ACCOUNT_ID', 'META_ADS_ACCESS_TOKEN'].map(name => ({ name, set: Boolean(env[name]?.trim()) })), dashboardUrl: 'https://adsmanager.facebook.com/', setupUrl: SETUP_URL },
    ]
  }
  async function request(url: URL, init: RequestInit): Promise<Json> {
    if (!['https://googleads.googleapis.com', 'https://graph.facebook.com', 'https://oauth2.googleapis.com'].includes(url.origin) || url.username || url.password) throw scopeError()
    let response: Response
    try { response = await fetcher(url, { ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) }) } catch { throw new MarketingProviderError('The provider response was not confirmed. Check its current recorded state before retrying.') }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      if ([400, 401, 403, 404].includes(response.status)) throw new MarketingProviderError(`The provider rejected this request (HTTP ${response.status}). Check account permissions and the selected budget.`, 'PROVIDER_REJECTED')
      if (response.status === 429) throw new MarketingProviderError('The provider rate limit was reached. Try again later.', 'RATE_LIMITED')
      throw new MarketingProviderError(`The provider response was not confirmed (HTTP ${response.status}).`)
    }
    if (!response.headers.get('content-type')?.toLowerCase().includes('application/json') || Number(response.headers.get('content-length')) > 2 * 1024 * 1024) { await response.body?.cancel().catch(() => undefined); throw new MarketingProviderError('The provider returned an unsupported response.') }
    const reader = response.body?.getReader(), decoder = new TextDecoder()
    if (!reader) throw new MarketingProviderError('The provider returned no readable result.')
    let raw = '', size = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2 * 1024 * 1024) { await reader.cancel(); throw new MarketingProviderError('The provider result was too large to confirm as complete.') }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let body: Json | null
    try { body = object(JSON.parse(raw)) } catch { throw new MarketingProviderError('The provider returned invalid JSON.') }
    if (!body || body.error || body.partialFailureError) throw new MarketingProviderError('The provider did not confirm a successful response.')
    return body
  }
  async function googleContext() {
    const env = environment(), config = configurations()[0]
    if (!config.configured || !config.accountId) throw new MarketingProviderError('Configure Google Ads account credentials in protected deployment settings.', 'NOT_CONFIGURED')
    let accessToken = env.GOOGLE_ADS_ACCESS_TOKEN?.trim()
    if (!accessToken) {
      const response = await request(new URL('https://oauth2.googleapis.com/token'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.GOOGLE_ADS_CLIENT_ID!, client_secret: env.GOOGLE_ADS_CLIENT_SECRET!, refresh_token: env.GOOGLE_ADS_REFRESH_TOKEN!, grant_type: 'refresh_token' }).toString() })
      if (typeof response.access_token !== 'string' || !credential(response.access_token)) throw new MarketingProviderError('Google did not return a valid access token.')
      accessToken = response.access_token
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'developer-token': env.GOOGLE_ADS_DEVELOPER_TOKEN!.trim(), 'Content-Type': 'application/json', Accept: 'application/json' }
    if (env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, '')
    const base = `https://googleads.googleapis.com/${env.GOOGLE_ADS_API_VERSION || 'v26'}/customers/${config.accountId}`
    const query = async (sql: string) => {
      const result = await request(new URL(`${base}/googleAds:search`), { method: 'POST', headers, body: JSON.stringify({ query: sql }) })
      // Narrow account/date queries must fit one page; do not publish truncated spend as complete.
      if (result.nextPageToken || (result.results !== undefined && !Array.isArray(result.results)) || (result.results === undefined && typeof result.fieldMask !== 'string')) throw new MarketingProviderError('Google returned an incomplete or unsupported report. Existing spend was not replaced.')
      return (result.results || []) as unknown[]
    }
    return { accountId: config.accountId, base, headers, query }
  }
  async function googleAccount(ctx: Awaited<ReturnType<typeof googleContext>>) {
    const rows = await ctx.query('SELECT customer.id, customer.currency_code, customer.time_zone FROM customer LIMIT 1')
    const customer = object(object(rows[0])?.customer), currency = marketingCurrencySchema.safeParse(customer?.currencyCode)
    if (!customer || String(customer.id) !== ctx.accountId || !currency.success || !safeString(customer.timeZone)) throw scopeError()
    return { accountId: ctx.accountId, currency: currency.data, timeZone: safeString(customer.timeZone) }
  }
  function metaContext() {
    const env = environment(), config = configurations()[1]
    if (!config.configured || !config.accountId) throw new MarketingProviderError('Configure the Meta ad account and access token in protected deployment settings.', 'NOT_CONFIGURED')
    const base = `https://graph.facebook.com/${env.META_GRAPH_API_VERSION || 'v27.0'}`
    return { accountId: config.accountId, base, headers: { Authorization: `Bearer ${env.META_ADS_ACCESS_TOKEN!.trim()}`, Accept: 'application/json' } }
  }
  async function metaAccount(ctx: ReturnType<typeof metaContext>) {
    const url = new URL(`${ctx.base}/act_${ctx.accountId}`)
    url.searchParams.set('fields', 'id,account_id,currency,timezone_name')
    const result = await request(url, { method: 'GET', headers: ctx.headers }), currency = marketingCurrencySchema.safeParse(result.currency)
    if (String(result.account_id) !== ctx.accountId || result.id !== `act_${ctx.accountId}` || !currency.success || !safeString(result.timezone_name)) throw scopeError()
    return { accountId: ctx.accountId, currency: currency.data, timeZone: safeString(result.timezone_name) }
  }
  async function readSpend(platform: MarketingPlatform, from: string, to: string): Promise<MarketingSpendSnapshot> {
    if (!marketingRangeSchema.safeParse({ from, to }).success) throw new MarketingProviderError('Choose a valid reporting range of at most 31 days.', 'INVALID_RANGE')
    // Order concurrent reports by when retrieval began, not when a slower
    // response happened to finish. The persistence watermark uses this value.
    const checkedAt = now().toISOString()
    let account: Awaited<ReturnType<typeof googleAccount>>, raw: unknown[]
    if (platform === 'google_ads') {
      const ctx = await googleContext()
      ;[account, raw] = await Promise.all([googleAccount(ctx), ctx.query(`SELECT customer.id, customer.currency_code, segments.date, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${from}' AND '${to}' ORDER BY segments.date LIMIT 32`)])
    } else if (platform === 'meta_ads') {
      const ctx = metaContext(), url = new URL(`${ctx.base}/act_${ctx.accountId}/insights`)
      url.search = new URLSearchParams({ fields: 'account_id,account_currency,date_start,date_stop,spend', level: 'account', time_increment: '1', time_range: JSON.stringify({ since: from, until: to }), limit: '100' }).toString()
      const [verified, result] = await Promise.all([metaAccount(ctx), request(url, { method: 'GET', headers: ctx.headers })])
      if (!Array.isArray(result.data) || object(result.paging)?.next) throw new MarketingProviderError('Meta returned an incomplete or unsupported report. Existing spend was not replaced.')
      account = verified; raw = result.data
    } else throw scopeError()
    if (raw.length > 31) throw scopeError()
    const seen = new Set<string>()
    const days = raw.map(value => {
      const row = object(value)
      if (!row) throw scopeError()
      const day = platform === 'google_ads' ? object(row.segments)?.date : row.date_start
      const rowAccount = platform === 'google_ads' ? object(row.customer)?.id : row.account_id
      const rowCurrency = platform === 'google_ads' ? object(row.customer)?.currencyCode : row.account_currency
      let amountMicros: string | null
      if (platform === 'google_ads') amountMicros = micros(object(row.metrics)?.costMicros)
      else { try { amountMicros = moneyToMicros(String(row.spend)) } catch { amountMicros = null } }
      if (typeof day !== 'string' || day < from || day > to || !/^\d{4}-\d{2}-\d{2}$/.test(day) || String(rowAccount) !== account.accountId || rowCurrency !== account.currency || amountMicros === null || seen.has(day) || (platform === 'meta_ads' && row.date_stop !== day)) throw scopeError()
      seen.add(day)
      return { day, amountMicros }
    })
    return { platform, ...account, from, to, days, checkedAt }
  }
  async function readBudget(platform: MarketingPlatform, targetId: string): Promise<MarketingBudgetTarget> {
    if (!digits(targetId)) throw scopeError()
    if (platform === 'google_ads') {
      const ctx = await googleContext(), [account, rows] = await Promise.all([googleAccount(ctx), ctx.query(`SELECT campaign_budget.id, campaign_budget.resource_name, campaign_budget.name, campaign_budget.amount_micros, campaign_budget.period, campaign_budget.status, campaign_budget.explicitly_shared, campaign_budget.reference_count FROM campaign_budget WHERE campaign_budget.id = ${targetId} LIMIT 1`)])
      const budget = object(object(rows[0])?.campaignBudget), amountMicros = micros(budget?.amountMicros)
      const resourceName = `customers/${ctx.accountId}/campaignBudgets/${targetId}`
      if (!budget || String(budget.id) !== targetId || budget.resourceName !== resourceName || budget.period !== 'DAILY' || budget.status !== 'ENABLED' || amountMicros === null) throw scopeError()
      const count = Number(budget.referenceCount)
      return { platform, ...account, targetId, name: safeString(budget.name) || `Budget ${targetId}`, amountMicros, shared: budget.explicitlyShared === true, affectedCount: Number.isSafeInteger(count) && count >= 0 ? count : null, state: safeString(budget.status), resourceName }
    }
    if (platform !== 'meta_ads') throw scopeError()
    const ctx = metaContext(), url = new URL(`${ctx.base}/${targetId}`)
    url.searchParams.set('fields', 'id,account_id,name,daily_budget,lifetime_budget,status,campaign{id,name,daily_budget,lifetime_budget}')
    const [account, budget] = await Promise.all([metaAccount(ctx), request(url, { method: 'GET', headers: ctx.headers })])
    const campaign = object(budget.campaign)
    if (budget.id !== targetId || String(budget.account_id) !== account.accountId || !/^\d{1,13}$/.test(String(budget.daily_budget)) || BigInt(String(budget.daily_budget)) <= BigInt(0) || BigInt(String(budget.lifetime_budget || '0')) > BigInt(0) || BigInt(String(campaign?.daily_budget || '0')) > BigInt(0) || BigInt(String(campaign?.lifetime_budget || '0')) > BigInt(0) || !['ACTIVE', 'PAUSED'].includes(String(budget.status))) throw scopeError()
    return { platform, ...account, targetId, name: safeString(budget.name) || `Ad set ${targetId}`, amountMicros: (BigInt(String(budget.daily_budget)) * BigInt(10000)).toString(), shared: false, affectedCount: 1, state: safeString(budget.status), resourceName: targetId }
  }
  async function writeBudget(target: MarketingBudgetTarget, amountMicros: string) {
    if (!digits(target.targetId) || !/^\d{1,15}$/.test(amountMicros) || BigInt(amountMicros) <= BigInt(0)) throw scopeError()
    if (target.platform === 'google_ads') {
      const ctx = await googleContext(), expected = `customers/${ctx.accountId}/campaignBudgets/${target.targetId}`
      if (target.accountId !== ctx.accountId || target.resourceName !== expected) throw scopeError()
      const result = await request(new URL(`${ctx.base}/campaignBudgets:mutate`), { method: 'POST', headers: ctx.headers, body: JSON.stringify({ operations: [{ update: { resourceName: expected, amountMicros }, updateMask: 'amountMicros' }], partialFailure: false }) })
      if (!Array.isArray(result.results) || object(result.results[0])?.resourceName !== expected) throw new MarketingProviderError('Google did not confirm the budget result. Reconcile the current provider amount before another action.')
      return
    }
    if (target.platform !== 'meta_ads' || BigInt(amountMicros) % BigInt(10000) !== BigInt(0)) throw new MarketingProviderError('Meta budgets require an amount in whole currency minor units.', 'UNSUPPORTED_AMOUNT')
    const ctx = metaContext()
    if (target.accountId !== ctx.accountId || target.resourceName !== target.targetId) throw scopeError()
    const result = await request(new URL(`${ctx.base}/${target.targetId}`), { method: 'POST', headers: { ...ctx.headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ daily_budget: (BigInt(amountMicros) / BigInt(10000)).toString() }).toString() })
    if (result.success !== true) throw new MarketingProviderError('Meta did not confirm the budget result. Reconcile the current provider amount before another action.')
  }
  return { configurations, readSpend, readBudget, writeBudget }
}
export const marketingProviders = createMarketingProviderClient()
