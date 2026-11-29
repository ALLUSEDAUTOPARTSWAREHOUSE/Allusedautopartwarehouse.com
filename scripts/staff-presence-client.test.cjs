const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/work-routing-policy.ts')
const { createStaffPresenceClient, isStaffPresenceResponse } = load('lib/staff-presence-client.ts', { '@/lib/work-routing-policy': policy })
const tabId = '11111111-1111-4111-8111-111111111111'
const initial = {
  checkedAt: '2026-11-28T12:00:00Z', availability: 'away', eligible: false, reason: 'away',
  lastHeartbeatAt: null, lastInteractionAt: null, assignments: { orders: 1, quotes: 2, chats: 0 },
  assignmentVersion: 'first-version', routingEnabled: false, heartbeatSeconds: 30, ttlSeconds: 90, idleSeconds: 300,
}
const result = body => Response.json(body)
const flush = () => new Promise(resolve => setImmediate(resolve))
function fixture(handler = () => result(initial)) {
  const requests = [], states = [], errors = []
  let clock = Date.parse(initial.checkedAt), visible = true, refreshes = 0
  const client = createStaffPresenceClient({
    tabId, now: () => clock, visible: () => visible,
    fetcher: async (url, init) => { const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request); return handler(request) },
    onState: state => states.push(state), onError: message => errors.push(message), onAssignmentsChanged: () => refreshes++,
  })
  return { client, requests, states, errors, get refreshes() { return refreshes }, advance(seconds) { clock += seconds * 1000 }, visible(value) { visible = value } }
}

test('presence startup reads own preference and routine heartbeat never chooses availability', async () => {
  const f = fixture()
  await f.client.refresh(); await f.client.heartbeat()
  assert.equal(f.requests[0].method, undefined)
  assert.deepEqual(f.requests[1].payload, { action: 'heartbeat', tabId, sequence: 1, visible: true, interactionAgeSeconds: 0 })
  assert.equal(f.requests[1].credentials, 'include'); assert.equal(f.requests[1].cache, 'no-store')
  assert.equal(f.states[0].availability, 'away'); assert.equal(f.refreshes, 0)
})

test('timing and visibility payloads never include keyboard, pointer, screen or record content', async () => {
  const f = fixture()
  f.advance(301); await f.client.heartbeat()
  assert.equal(f.requests[0].payload.interactionAgeSeconds, 301)
  f.client.interact({ key: 'private-password', target: { value: 'private-customer-note' }, clientX: 200 })
  f.advance(7); f.visible(false); await f.client.heartbeat()
  assert.deepEqual(Object.keys(f.requests[1].payload).sort(), ['action', 'interactionAgeSeconds', 'sequence', 'tabId', 'visible'].sort())
  assert.equal(f.requests[1].payload.interactionAgeSeconds, 7); assert.equal(f.requests[1].payload.visible, false)
  assert.doesNotMatch(JSON.stringify(f.requests), /private-password|private-customer-note|clientX/)
})

test('an explicit availability click is distinct from routine heartbeat and resets its interaction age', async () => {
  const f = fixture(request => result({ ...initial, availability: request.payload?.availability || 'away' }))
  f.advance(500); await f.client.setAvailability('available'); await f.client.heartbeat(); await f.client.setAvailability('away')
  assert.deepEqual(f.requests.map(item => [item.payload.action, item.payload.availability, item.payload.sequence]), [['availability', 'available', 1], ['heartbeat', undefined, 2], ['availability', 'away', 3]])
  assert.equal(f.requests[0].payload.interactionAgeSeconds, 0)
  assert.equal(f.states.at(-1).availability, 'away')
})

test('overlapping heartbeat requests serialize and send the most recent visibility afterward', async () => {
  let release
  const f = fixture(() => f.requests.length === 1 ? new Promise(resolve => { release = () => resolve(result(initial)) }) : result(initial))
  const first = f.client.heartbeat(); await flush()
  f.visible(false); const second = f.client.heartbeat()
  assert.equal(f.requests.length, 1)
  release(); await Promise.all([first, second]); await flush()
  assert.equal(f.requests.length, 2)
  assert.equal(f.requests[1].payload.visible, false)
  assert.ok(f.requests[1].payload.sequence > f.requests[0].payload.sequence)
})

test('final hidden signal supersedes in-flight visibility and stopped clients cannot claim new presence', async () => {
  let release
  const f = fixture(request => request.keepalive ? result(initial) : new Promise(resolve => { release = () => resolve(result({ ...initial, eligible: true, reason: 'available' })) }))
  const pending = f.client.heartbeat(); await flush()
  f.client.stop()
  assert.equal(f.requests[1].keepalive, true)
  assert.equal(f.requests[1].payload.visible, false)
  assert.ok(f.requests[1].payload.sequence > f.requests[0].payload.sequence)
  release(); await pending; await f.client.heartbeat(); await f.client.refresh()
  assert.equal(f.requests.length, 2); assert.equal(f.states.length, 0)
})

test('pagehide can be followed by a restored page without permanently stopping its monitor', async () => {
  const f = fixture()
  await f.client.heartbeat(); f.client.hide(); f.client.interact(); await f.client.heartbeat()
  assert.deepEqual(f.requests.map(item => item.payload.visible), [true, false, true])
  assert.deepEqual(f.requests.map(item => item.payload.sequence), [1, 2, 3])
})

test('new assignment evidence refreshes the workspace once, not on every heartbeat', async () => {
  let count = 0
  const f = fixture(() => result({ ...initial, assignmentVersion: ++count > 2 ? 'new-work' : initial.assignmentVersion }))
  await f.client.refresh(); await f.client.heartbeat(); await f.client.heartbeat(); await f.client.heartbeat()
  assert.equal(f.refreshes, 1)
  assert.equal(f.states.length, 4)
})

test('unverified and failed reads report unconfirmed availability without fabricated state', async () => {
  assert.equal(isStaffPresenceResponse({ ...initial, assignments: { orders: -1, quotes: 0, chats: 0 } }), false)
  let request = 0
  const f = fixture(() => { request++; if (request === 1) return result({ ...initial, reason: 'made-up-status' }); if (request === 2) return Response.json({ error: 'private-server-details' }, { status: 503 }); throw Error('private-network-details') })
  await f.client.refresh(); await f.client.refresh(); await f.client.refresh()
  assert.equal(f.states.length, 0); assert.equal(f.errors.length, 3)
  assert.ok(f.errors.every(message => /could not be confirmed/.test(message)))
  assert.doesNotMatch(JSON.stringify(f.errors), /private-/)
})
