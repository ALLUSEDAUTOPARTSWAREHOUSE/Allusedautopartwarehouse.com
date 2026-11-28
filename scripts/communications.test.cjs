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
const policy = load('lib/communications-policy.ts')
const backend = load('lib/admin-communications.ts', { 'server-only': {}, '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/communications-policy': policy })
const env = { JUSTCALL_API_KEY: 'private-justcall-key', JUSTCALL_API_SECRET: 'private-justcall-secret', RESEND_API_KEY: 'private-mailer-key', RESEND_READ_API_KEY: 'private-read-key', EMAIL_FROM: 'AUAPW <orders@example.com>', RESEND_RECEIVING_ENABLED: 'true' }
function fixture(options = {}) {
  const requests = []
  const service = backend.createAdminCommunicationsService({
    session: async () => options.session === undefined ? { email: 'manager@example.com' } : options.session,
    environment: () => options.env || env,
    fetcher: async (url, init) => { requests.push({ url: String(url), ...init }); return options.response ? options.response() : Response.json({ data: [], has_more: false, next_page_link: null }) },
    now: () => new Date('2026-11-28T14:00:00Z'),
  })
  return { service, requests }
}

test('configuration returns only presence and safe sender details without testing providers', async () => {
  const f = fixture(), config = await f.service.getConfiguration()
  assert.equal(config.justcall.configured, true); assert.equal(config.email.sender, env.EMAIL_FROM)
  assert.equal(config.email.senderMode, 'custom'); assert.equal(config.email.receivingEnabled, true)
  assert.equal(f.requests.length, 0)
  assert.doesNotMatch(JSON.stringify(config), /private-/)
  const invalid = fixture({ env: { EMAIL_FROM: 'bad\r\n<header>', RESEND_API_KEY: 'key\r\nunsafe' } })
  assert.equal((await invalid.service.getConfiguration()).email.senderMode, 'invalid')
  assert.equal((await invalid.service.getConfiguration()).email.configured, false)
})

test('unauthorized and unconfigured reads make no provider call and do not invent empty indexes', async () => {
  const denied = fixture({ session: null })
  await assert.rejects(denied.service.getConfiguration(), error => error.status === 401)
  await assert.rejects(denied.service.readIndex({ section: 'calls' }), error => error.status === 401)
  assert.equal(denied.requests.length, 0)
  const missing = fixture({ env: {} }), result = await missing.service.readIndex({ section: 'calls' })
  assert.equal(result.status, 'not_configured'); assert.equal(result.items, null); assert.equal(missing.requests.length, 0)
  const receiving = fixture({ env: { RESEND_API_KEY: 'test-key' } })
  assert.equal((await receiving.service.readIndex({ section: 'received' })).status, 'not_enabled')
  assert.equal(receiving.requests.length, 0)
})

test('call index authenticates only to JustCall and omits recordings, notes and AI payloads', async () => {
  const f = fixture({ response: () => Response.json({ data: [{ id: 123, contact_name: 'Customer', contact_number: '+15555550111', agent_id: 456, agent_name: 'Sales', justcall_number: '+15555550222', call_date: '2026-11-28', call_time: '12:31:15', call_info: { direction: 'Incoming', type: 'Answered', disposition: 'Follow up', recording: 'https://secret.example/recording', notes: 'private-call-note' }, call_duration: { total_duration: 31 }, justcall_ai: { call_summary: 'private-ai-summary' } }], next_page_link: 'https://api.justcall.io/v2.1/calls?page=2&last_call_id_fetched=123' }) })
  const result = await f.service.readIndex({ section: 'calls' })
  assert.equal(result.status, 'ready'); assert.equal(result.items[0].durationSeconds, 31)
  assert.equal(result.items[0].dateTimeUtc, '2026-11-28T12:31:15Z'); assert.equal(result.items[0].outcome, 'Answered')
  assert.equal(result.nextCursor, 'jc:2:123'); assert.equal(result.hasMore, true)
  assert.doesNotMatch(JSON.stringify(result), /recording|private-call-note|private-ai-summary/) // explanatory limitations may mention recordings, not singular recording field
  assert.equal(f.requests[0].method, 'GET'); assert.equal(f.requests[0].redirect, 'error'); assert.equal(f.requests[0].cache, 'no-store')
  assert.equal(f.requests[0].headers.Authorization, 'private-justcall-key:private-justcall-secret')
  const url = new URL(f.requests[0].url); assert.equal(url.origin, 'https://api.justcall.io'); assert.equal(url.searchParams.get('per_page'), '20')
  await f.service.readIndex({ section: 'calls', cursor: result.nextCursor })
  assert.equal(new URL(f.requests[1].url).searchParams.get('last_call_id_fetched'), '123')
})

test('provider-controlled next URLs and browser-supplied URLs cannot redirect credentials', async () => {
  const f = fixture({ response: () => Response.json({ data: [], next_page_link: 'https://attacker.example/steal?page=2' }) })
  const result = await f.service.readIndex({ section: 'calls' })
  assert.equal(result.nextCursor, null); assert.equal(result.hasMore, null)
  await assert.rejects(f.service.readIndex({ section: 'calls', cursor: 'https://attacker.example' }), error => error.status === 400)
  await assert.rejects(f.service.readIndex({ section: 'calls', url: 'https://attacker.example' }), error => error.status === 400)
  assert.equal(f.requests.length, 1)
})

test('email index uses the optional inspection key and excludes message bodies and hidden recipients', async () => {
  const f = fixture({ response: () => Response.json({ object: 'list', has_more: true, data: [{ id: 'email_123', from: 'orders@example.com', to: ['buyer@example.com'], subject: 'Order update', created_at: '2026-11-28T12:00:00Z', last_event: 'delivered', bcc: ['hidden@example.com'], html: 'secret-body', text: 'secret-body', attachments: [{ id: 'secret-attachment' }] }] }) })
  const result = await f.service.readIndex({ section: 'sent' })
  assert.equal(result.status, 'ready'); assert.equal(result.items[0].lastEvent, 'delivered'); assert.equal(result.nextCursor, 'email_123')
  assert.doesNotMatch(JSON.stringify(result.items), /secret-body|secret-attachment|hidden@example/)
  assert.equal(f.requests[0].headers.Authorization, 'Bearer private-read-key')
  assert.equal(new URL(f.requests[0].url).pathname, '/emails')
})

test('domain results identify the configured sender but do not claim mail delivery', async () => {
  const f = fixture({ response: () => Response.json({ object: 'list', has_more: false, data: [{ id: 'domain_123', name: 'example.com', status: 'verified', capabilities: { sending: 'enabled', receiving: 'disabled' } }] }) })
  const result = await f.service.readIndex({ section: 'domains' })
  assert.equal(result.items[0].matchesSender, true); assert.equal(result.items[0].sending, 'enabled')
  assert.match(result.limitations[0], /not proof/)
})

test('provider rejection, rate limits, malformed and oversized results never expose provider errors or report zero', async () => {
  for (const [status, expected] of [[403, 'forbidden'], [429, 'rate_limited'], [500, 'unavailable']]) {
    const f = fixture({ response: () => Response.json({ error: 'private-provider-secret' }, { status }) })
    const result = await f.service.readIndex({ section: 'calls' })
    assert.equal(result.status, expected); assert.equal(result.items, null); assert.doesNotMatch(JSON.stringify(result), /private-provider/)
  }
  for (const response of [() => Response.json({ unsupported: [] }), () => Response.json({ data: [{ no_id: true }] }), () => new Response('x'.repeat(1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } })]) {
    const result = await fixture({ response }).service.readIndex({ section: 'calls' })
    assert.equal(result.status, 'unavailable'); assert.equal(result.items, null)
  }
})

test('communications endpoint enforces admin, origin, body size and supported reads', async () => {
  let session = null, calls = 0
  const route = load('app/api/admin/communications/route.ts', {
    '@/lib/admin-auth': { getAdminSession: async () => session }, '@/lib/communications-policy': policy,
    '@/lib/admin-communications': { CommunicationsError: backend.CommunicationsError, getCommunicationsConfiguration: async () => ({}), readCommunicationsIndex: async input => { calls++; return input } },
  })
  const request = (body, origin = 'https://shop.example') => new Request('https://shop.example/api/admin/communications', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await route.GET()).status, 401); assert.equal((await route.POST(request({ section: 'calls' }))).status, 401)
  session = { email: 'manager@example.com' }
  assert.equal((await route.POST(request({ section: 'calls' }, 'https://evil.example'))).status, 403)
  assert.equal((await route.POST(request({ section: 'calls', apiKey: 'not-accepted' }))).status, 400)
  assert.equal((await route.POST(request({ section: 'calls', cursor: 'x'.repeat(3000) }))).status, 413)
  assert.equal(calls, 0)
  const response = await route.POST(request({ section: 'calls' }))
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(calls, 1)
})
