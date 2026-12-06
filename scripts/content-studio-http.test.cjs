const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', code)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
class AccessError extends Error { constructor(message, status = 403, code = 'FORBIDDEN') { super(message); this.status = status; this.code = code } }
class ContentError extends AccessError { constructor(message, status = 400, code = 'CONTENT_INVALID') { super(message, status, code) } }
class StaffError extends AccessError {}
const presets = load('lib/ai/model-presets.ts')
const productPolicy = load('lib/product-editor-policy.ts')
const policy = load('lib/content-studio-policy.ts', { '@/lib/ai/model-presets': presets, '@/lib/product-editor-policy': productPolicy })
const http = load('lib/staff-management-http.ts', { 'server-only': {}, '@/lib/request-origin': load('lib/request-origin.ts'), '@/lib/staff-management': { StaffManagementError: StaffError } })
const origin = 'https://portal.example.test'
const input = () => ({ action: 'generate', requestId: randomUUID(), format: 'listing', target: { kind: 'catalog', brand: 'ford', slug: 'sample-engine' } })
function fixture() {
  const calls = [], paths = []; let denied = false, failed = false
  const studio = Object.fromEntries(['listRuns', 'backlog', 'getRun', 'events', 'mutate'].map(name => [name, async value => { calls.push({ name, value }); if (failed) throw Error('private DB URL and secret'); return name === 'mutate' ? { id: value.runId || value.requestId, status: value.action === 'publish_page' ? 'published' : 'pending_review', productEditorUrl: '/admin/products/ford/sample-engine' } : { checkedAt: '2026-11-28T12:00:00Z', value } }]))
  const route = load('app/api/admin/content-studio/route.ts', {
    'next/cache': { revalidatePath: path => paths.push(path) }, '@/lib/content-studio-policy': policy,
    '@/lib/content-studio': { contentStudio: studio, ContentStudioError: ContentError },
    '@/lib/portal-employee': { PortalAccessError: AccessError, requirePortalEmployee: async full => { assert.equal(full, true); if (denied) throw new AccessError('Sign in required', 401); return { administrator: true } } },
    '@/lib/staff-management-http': http, '@/lib/staff-management': { StaffManagementError: StaffError },
  })
  return { route, calls, paths, deny: () => { denied = true }, fail: () => { failed = true } }
}
function post(body, extra = {}) { return new Request(`${origin}/api/admin/content-studio`, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body) }) }

test('content HTTP authenticates before parsing or reading storage, including malicious queries', async () => {
  const f = fixture(); f.deny()
  assert.equal((await f.route.GET(new Request(`${origin}/api/admin/content-studio?view=unsupported`))).status, 401)
  assert.equal((await f.route.POST(post('invalid JSON', { origin: 'https://untrusted.test' }))).status, 401)
  assert.deepEqual(f.calls, [])
})
test('content HTTP bounds JSON bytes and rejects cross-origin and unsupported command fields', async () => {
  const f = fixture()
  assert.equal((await f.route.POST(post(input(), { origin: 'https://untrusted.test' }))).status, 403)
  assert.equal((await f.route.POST(post(' '.repeat(4097)))).status, 413)
  assert.equal((await f.route.POST(post(input(), { 'content-type': 'text/plain' }))).status, 415)
  assert.equal((await f.route.POST(post({ ...input(), publish: true, administrator: true }))).status, 400)
  assert.equal((await f.route.POST(post({ ...input(), model: 'arbitrary/provider' }))).status, 400)
  assert.deepEqual(f.calls, [])
})
test('content HTTP reads named views without generating, caches privately, and rejects malformed run references', async () => {
  const f = fixture(), id = randomUUID()
  for (const query of ['', '?view=backlog', `?view=run&runId=${id}`, `?view=events&runId=${id}`]) {
    const result = await f.route.GET(new Request(`${origin}/api/admin/content-studio${query}`))
    assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'private, no-store')
  }
  for (const query of ['?view=run', '?view=run&runId=not-a-run', '?view=queue&email=private', '?page=-1']) assert.equal((await f.route.GET(new Request(`${origin}/api/admin/content-studio${query}`))).status, 400)
  assert.deepEqual(f.calls.map(call => call.name), ['listRuns', 'backlog', 'getRun', 'events'])
})
test('content HTTP returns the exact canonical receipt and invalidates public pages only on explicit publication', async () => {
  const f = fixture(), request = input(); request.requestId = request.requestId.toUpperCase()
  const result = await f.route.POST(post(request)), body = await result.json()
  assert.equal(result.status, 200); assert.equal(body.requestId, request.requestId.toLowerCase()); assert.equal(body.run.id, body.requestId)
  assert.deepEqual(f.paths, ['/admin/content-studio'])
  assert.equal(f.calls[0].value.engine, 'template')
  const publish = { action: 'publish_page', requestId: randomUUID(), runId: randomUUID(), expectedRevision: randomUUID(), reason: 'Reviewed against source' }
  assert.equal((await f.route.POST(post(publish))).status, 200)
  assert.deepEqual(f.paths.slice(-3), ['/admin/content-studio', `/parts-guides/${publish.runId}`, '/parts-guides'])
})
test('content HTTP sanitizes unclassified service failures without asserting a saved result', async () => {
  const f = fixture(); f.fail()
  const result = await f.route.POST(post(input())), body = await result.json()
  assert.equal(result.status, 503); assert.equal(body.success, undefined); assert.doesNotMatch(JSON.stringify(body), /private DB|secret/)
  assert.deepEqual(f.paths, [])
})
test('assistant content/CRM tools expose bounded status evidence without customer text or mutation capabilities', async () => {
  const calls = []
  const helpers = load('lib/content-crm-assistant-tools.ts', { 'server-only': {}, ai: { tool: value => value },
    '@/lib/crm-sync': { getCrmSyncSnapshot: async input => { calls.push(input); return { checkedAt: 'now', scope: input.scope, summary: { pending: 2 }, backgroundSync: { enabled: false }, lastRun: null, runs: [{ id: 'run', requestId: 'request', processed: 2, linked: 1, ambiguous: 1, standalone: 0, remaining: 0, createdAt: 'now', customerEmail: 'private@example.test' }], records: [{ email: 'private@example.test' }], note: 'Limited to native sources.' } } },
    '@/lib/content-studio': { contentStudio: { listRuns: async page => ({ page, checkedAt: 'now', hasMore: false, runs: [{ id: 'run', status: 'pending_review', evidence: { sourceUrl: '/admin/products/ford/engine', privateCustomer: 'private@example.test' }, draft: { missingFields: ['VIN'], body: 'Private source text' } }], templates: [{ text: 'Private callback data' }] }), backlog: async () => { throw new AccessError('Access changed', 403) } } },
  }).createContentCrmAssistantTools()
  assert.deepEqual(Object.keys(helpers), ['getCrmSyncReport', 'getContentWorkReport'])
  const sync = await helpers.getCrmSyncReport.execute({ scope: 'test' }), content = await helpers.getContentWorkReport.execute({ view: 'queue' })
  assert.equal(sync.limit, 10); assert.equal(content.limit, 20); assert.equal(calls[0].scope, 'test')
  assert.doesNotMatch(JSON.stringify({ sync, content }), /private@example|Private source|Private callback/)
  await assert.rejects(helpers.getContentWorkReport.execute({ view: 'backlog' }), /Access changed/)
})
