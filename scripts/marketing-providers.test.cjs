const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/marketing-policy.ts')
const backend = load('lib/marketing-providers.ts', { 'server-only': {}, '@/lib/marketing-policy': policy })
const googleEnv = { GOOGLE_ADS_CUSTOMER_ID: '123-456-7890', GOOGLE_ADS_DEVELOPER_TOKEN: 'private-developer-token', GOOGLE_ADS_ACCESS_TOKEN: 'private-access-token' }
const metaEnv = { META_AD_ACCOUNT_ID: 'act_1234567890', META_ADS_ACCESS_TOKEN: 'private-meta-token' }
const target = { platform: 'google_ads', accountId: '1234567890', targetId: '456', name: 'Parts budget', currency: 'USD', amountMicros: '10000000', timeZone: 'America/Chicago', shared: true, affectedCount: 2, state: 'ENABLED', resourceName: 'customers/1234567890/campaignBudgets/456' }
const json = data => Response.json(data)
function fixture(env, responder) {
  const requests = []
  const client = backend.createMarketingProviderClient({ environment: () => env, now: () => new Date('2026-11-28T12:00:00Z'), fetcher: async (url, init) => { const entry = { url: String(url), ...init }; requests.push(entry); return responder(entry) } })
  return { client, requests }
}
function googleResponse(request) {
  if (request.url.includes('oauth2.googleapis.com')) return json({ access_token: 'private-refreshed-token' })
  const body = JSON.parse(request.body)
  if (body.operations) return json({ results: [{ resourceName: target.resourceName }] })
  if (body.query.includes('campaign_budget')) return json({ results: [{ campaignBudget: { id: '456', resourceName: target.resourceName, name: 'Parts budget', amountMicros: '10000000', explicitlyShared: true, referenceCount: '2', period: 'DAILY', status: 'ENABLED' } }] })
  if (body.query.includes('segments.date')) return json({ results: [{ customer: { id: '1234567890', currencyCode: 'USD' }, segments: { date: '2026-11-28' }, metrics: { costMicros: '1234567' } }] })
  return json({ results: [{ customer: { id: '1234567890', currencyCode: 'USD', timeZone: 'America/Chicago' } }] })
}
function metaResponse(request, overrides = {}) {
  const url = new URL(request.url)
  if (request.method === 'POST') return json({ success: true })
  if (url.pathname.endsWith('/insights')) return json({ data: [{ account_id: '1234567890', account_currency: 'USD', date_start: '2026-11-28', date_stop: '2026-11-28', spend: '12.34' }] })
  if (url.pathname.endsWith('/act_1234567890')) return json({ id: 'act_1234567890', account_id: '1234567890', currency: 'USD', timezone_name: 'America/Chicago' })
  return json({ id: '456', account_id: '1234567890', name: 'Parts ad set', daily_budget: '1000', lifetime_budget: '0', status: 'ACTIVE', campaign: { id: '987', daily_budget: '0', lifetime_budget: '0' }, ...overrides })
}

test('amount conversion preserves exact micros and rejects unsupported monetary inputs', () => {
  assert.equal(policy.moneyToMicros('0.1'), '100000')
  assert.equal(policy.moneyToMicros('123456789.123456'), '123456789123456')
  assert.equal(policy.microsToMoney('123456789123456'), '123456789.123456')
  assert.equal(policy.microsToMoney('10000000'), '10.00')
  assert.equal(policy.microsToMoney('1'), '0.000001')
  for (const value of ['1e6', '-1', 'NaN', '0.0000001']) assert.throws(() => policy.moneyToMicros(value))
  assert.equal(policy.marketingBudgetSchema.safeParse({ requestId: '11111111-1111-4111-8111-111111111111', platform: 'meta_ads', targetId: '123', amount: '0', currency: 'USD' }).success, false)
  assert.equal(policy.marketingRangeSchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success, false)
  assert.equal(policy.marketingRangeSchema.safeParse({ from: '2026-01-01', to: '2026-03-01' }).success, false)
})

test('configuration readiness never returns credentials or treats missing auth as connected', async () => {
  const f = fixture({ ...googleEnv, ...metaEnv }, () => { throw Error('No provider call expected') })
  const config = f.client.configurations()
  assert.deepEqual(config.map(item => item.configured), [true, true])
  assert.equal(config[0].accountId, '1234567890'); assert.doesNotMatch(JSON.stringify(config), /private-/)
  assert.equal(f.requests.length, 0)
  const empty = fixture({}, () => { throw Error('No provider call expected') })
  await assert.rejects(empty.client.readSpend('google_ads', '2026-11-28', '2026-11-28'), error => error.code === 'NOT_CONFIGURED')
  assert.equal(empty.requests.length, 0)
})

test('Google spend uses pinned authenticated report queries with exact micros and account timezone', async () => {
  const f = fixture(googleEnv, googleResponse), snapshot = await f.client.readSpend('google_ads', '2026-11-28', '2026-11-28')
  assert.deepEqual(snapshot.days, [{ day: '2026-11-28', amountMicros: '1234567' }])
  assert.equal(snapshot.currency, 'USD'); assert.equal(snapshot.timeZone, 'America/Chicago')
  for (const request of f.requests) {
    assert.equal(new URL(request.url).origin, 'https://googleads.googleapis.com')
    assert.equal(request.redirect, 'error'); assert.equal(request.cache, 'no-store')
    assert.equal(request.headers.Authorization, 'Bearer private-access-token')
    assert.equal(JSON.parse(request.body).operations, undefined)
    assert.doesNotMatch(request.url, /private-/)
  }
})

test('spend freshness retains request start when a delayed report completes later', async () => {
  const startedAt = '2026-11-28T12:00:00.000Z'
  let clock = new Date(startedAt)
  const client = backend.createMarketingProviderClient({
    environment: () => googleEnv,
    now: () => clock,
    fetcher: async (url, init) => {
      clock = new Date('2026-11-28T12:01:00.000Z')
      return googleResponse({ url: String(url), ...init })
    },
  })
  const snapshot = await client.readSpend('google_ads', '2026-11-28', '2026-11-28')
  assert.equal(snapshot.checkedAt, startedAt)
  assert.equal(clock.toISOString(), '2026-11-28T12:01:00.000Z')
  assert.deepEqual(snapshot.days, [{ day: '2026-11-28', amountMicros: '1234567' }])
})

test('Google budget preview reports shared impact and writing only updates the exact amount', async () => {
  const f = fixture(googleEnv, googleResponse), found = await f.client.readBudget('google_ads', '456')
  assert.deepEqual(found, target)
  const reads = f.requests.length
  await f.client.writeBudget(found, '20000000')
  assert.equal(f.requests.length, reads + 1)
  const payload = JSON.parse(f.requests.at(-1).body)
  // google.protobuf.FieldMask uses lower-camel JSON names on the REST wire.
  assert.deepEqual(payload, { operations: [{ update: { resourceName: target.resourceName, amountMicros: '20000000' }, updateMask: 'amountMicros' }], partialFailure: false })
  await assert.rejects(f.client.writeBudget({ ...found, accountId: '9876543210' }, '20000000'), error => error.code === 'UNSUPPORTED_SCOPE')
})

test('Google OAuth refresh keeps secrets in server request bodies and validates returned token', async () => {
  const f = fixture({ GOOGLE_ADS_CUSTOMER_ID: '1234567890', GOOGLE_ADS_DEVELOPER_TOKEN: 'private-developer', GOOGLE_ADS_CLIENT_ID: 'private-client', GOOGLE_ADS_CLIENT_SECRET: 'private-client-secret', GOOGLE_ADS_REFRESH_TOKEN: 'private-refresh' }, googleResponse)
  const result = await f.client.readBudget('google_ads', '456')
  assert.equal(f.requests[0].url, 'https://oauth2.googleapis.com/token')
  assert.equal(new URLSearchParams(f.requests[0].body).get('grant_type'), 'refresh_token')
  assert.equal(f.requests[1].headers.Authorization, 'Bearer private-refreshed-token')
  assert.doesNotMatch(JSON.stringify(result), /private-/)
})

test('Meta indexes daily spend without following provider next links and maps minor units exactly', async () => {
  const f = fixture(metaEnv, request => metaResponse(request)), snapshot = await f.client.readSpend('meta_ads', '2026-11-28', '2026-11-28')
  assert.deepEqual(snapshot.days, [{ day: '2026-11-28', amountMicros: '12340000' }])
  const found = await f.client.readBudget('meta_ads', '456')
  assert.equal(found.amountMicros, '10000000')
  await f.client.writeBudget(found, '12340000')
  assert.equal(new URLSearchParams(f.requests.at(-1).body).get('daily_budget'), '1234')
  assert.equal(f.requests.at(-1).headers.Authorization, 'Bearer private-meta-token')
  assert.doesNotMatch(f.requests.at(-1).url, /private-/)
  await assert.rejects(f.client.writeBudget(found, '12340001'), error => error.code === 'UNSUPPORTED_AMOUNT')
})

test('foreign account, campaign-controlled budget and lifetime budget are rejected before a Meta write', async () => {
  for (const overrides of [{ account_id: '999' }, { campaign: { id: '987', daily_budget: '5000' } }, { lifetime_budget: '10000' }]) {
    const f = fixture(metaEnv, request => metaResponse(request, overrides))
    await assert.rejects(f.client.readBudget('meta_ads', '456'), error => error.code === 'UNSUPPORTED_SCOPE')
    assert.ok(f.requests.every(request => request.method === 'GET'))
  }
})

test('incomplete, malformed or foreign-account spend cannot replace a recorded reporting window', async () => {
  for (const invalid of [{ nextPageToken: 'more', results: [] }, {}, { results: [{ customer: { id: '999', currencyCode: 'USD' }, segments: { date: '2026-11-28' }, metrics: { costMicros: '1000' } }] }]) {
    const f = fixture(googleEnv, request => JSON.parse(request.body).query.includes('segments.date') ? json(invalid) : googleResponse(request))
    await assert.rejects(f.client.readSpend('google_ads', '2026-11-28', '2026-11-28'))
  }
  const meta = fixture(metaEnv, request => request.url.includes('/insights') ? json({ data: [], paging: { next: 'https://attacker.example/?access_token=secret' } }) : metaResponse(request))
  await assert.rejects(meta.client.readSpend('meta_ads', '2026-11-28', '2026-11-28'))
  assert.ok(meta.requests.every(request => new URL(request.url).origin === 'https://graph.facebook.com'))
})

test('provider errors stay sanitized and do not expose token-bearing response bodies', async () => {
  for (const status of [403, 429, 500]) {
    const f = fixture(googleEnv, () => Response.json({ error: 'private-provider-token' }, { status }))
    await assert.rejects(f.client.readBudget('google_ads', '456'), error => !error.message.includes('private-provider'))
  }
})

test('marketing route validates decisions and rejects requests before invoking financial operations', async () => {
  let session = null, calls = 0
  class MarketingError extends Error { constructor(message, status) { super(message); this.status = status } }
  const route = load('app/api/admin/marketing/route.ts', { '@/lib/admin-auth': { getAdminSession: async () => session }, '@/lib/marketing-policy': policy, '@/lib/marketing-finance': { MarketingError, marketingFinance: { decideBudget: async () => { calls++; return { proposal: { status: 'completed' } } } } } })
  const request = (body, origin = 'https://shop.example') => new Request('https://shop.example/api/admin/marketing', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const decision = { action: 'decide_budget', proposalId: '11111111-1111-4111-8111-111111111111', decision: 'approve' }
  assert.equal((await route.POST(request(decision))).status, 401)
  session = { email: 'owner@example.com' }
  assert.equal((await route.POST(request(decision, 'https://evil.example'))).status, 403)
  assert.equal((await route.POST(request({ ...decision, amount: '999999' }))).status, 400)
  assert.equal((await route.POST(request({ ...decision, text: 'x'.repeat(9000) }))).status, 413)
  assert.equal(calls, 0)
  assert.equal((await route.POST(request(decision))).status, 200); assert.equal(calls, 1)
})
