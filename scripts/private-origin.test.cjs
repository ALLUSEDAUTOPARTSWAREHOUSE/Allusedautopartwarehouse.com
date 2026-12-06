const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { NextRequest } = require('next/server')
const { z } = require('zod')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts') : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
class HttpError extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code }
}
const origin = 'http://127.0.0.1:3100'
function request(path, body, suppliedOrigin = origin) {
  return new NextRequest(`${origin}${path}`, { method: 'POST', headers: {
    host: '127.0.0.1:3100', 'content-type': 'application/json',
    ...(suppliedOrigin === null ? {} : { origin: suppliedOrigin }),
  }, body: JSON.stringify(body) })
}

test('all seven private JSON transports accept the actual loopback origin and still reject missing or foreign origins', async () => {
  const presets = load('lib/ai/model-presets.ts')
  const cases = [
    ['lib/ai/assistant-request.ts', 'readAssistantRequest', { 'server-only': {}, '@/lib/ai/model-presets': presets }, { messages: [{ id: 'q1', role: 'user', parts: [{ type: 'text', text: 'Recorded status?' }] }] }],
    ['lib/fulfillment-http.ts', 'readFulfillmentBody', { '@/lib/fulfillment': { FulfillmentError: HttpError } }, {}],
    ['lib/crm-http.ts', 'readCrmJson', { 'server-only': {}, '@/lib/crm': { CrmError: HttpError } }, {}],
    ['lib/work-routing-http.ts', 'readWorkRoutingJson', { 'server-only': {}, '@/lib/work-routing': { WorkRoutingError: HttpError } }, {}],
    ['lib/product-editor-http.ts', 'readProductEditorBody', { '@/lib/product-editor': { ProductEditorError: HttpError } }, {}],
    ['lib/knowledge-http.ts', 'readKnowledgeBody', { '@/lib/knowledge': { KnowledgeError: HttpError }, '@/lib/portal-employee': { PortalAccessError: HttpError }, '@/lib/portal-catalog': { PortalCatalogError: HttpError } }, {}],
    ['lib/staff-management-http.ts', 'readStaffManagementJson', { 'server-only': {}, '@/lib/staff-management': { StaffManagementError: HttpError } }, {}, z.object({}).strict()],
  ]
  for (const [path, method, dependencies, body, schema] of cases) {
    const read = load(path, dependencies)[method]
    const sameOrigin = request('/api/test-private', body)
    assert.equal(new URL(sameOrigin.url).hostname, 'localhost', 'exercise installed NextRequest normalization')
    assert.ok(await read(sameOrigin, schema), path)
    for (const rejected of [null, 'http://localhost:3100', 'https://attacker.example']) {
      await assert.rejects(read(request('/api/test-private', body, rejected), schema), error => error.status === 403, path)
    }
  }
})

test('an authenticated mutation reaches its service on loopback while rejected origins and anonymous requests do not write', async () => {
  let actor = { id: 'signed-in-agent', name: 'Agent', role: 'sales_agent' }
  const calls = []
  const api = load('app/api/record-activity/route.ts', {
    '@/lib/record-activity': {
      getActivityActor: async () => actor,
      getRecordActivityReport: async () => ({ available: true }),
      recordActivity: async (verifiedActor, input) => { calls.push({ verifiedActor, input }); return { ok: true } },
    },
  })
  const body = { eventId: '10000000-0000-4000-8000-000000000001', recordType: 'order', recordId: 'test-order', action: 'record_opened' }
  assert.equal((await api.POST(request('/api/record-activity', body))).status, 200)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].verifiedActor, actor)
  for (const rejected of [null, 'http://localhost:3100', 'https://attacker.example']) assert.equal((await api.POST(request('/api/record-activity', body, rejected))).status, 403)
  assert.equal(calls.length, 1)
  actor = null
  assert.equal((await api.POST(request('/api/record-activity', body, 'https://attacker.example'))).status, 401)
  assert.equal(calls.length, 1)
})
