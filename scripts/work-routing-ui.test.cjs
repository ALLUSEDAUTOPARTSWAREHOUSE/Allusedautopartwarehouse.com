const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function load(path, dependencies = {}, globals = {}) {
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', ...Object.keys(globals), output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = load('lib/work-routing-policy.ts')
const data = {
  checkedAt: '2026-11-28T12:00:00Z', settings: { enabled: false, updatedAt: '2026-11-28T11:00:00.000000Z' },
  staff: [{ id: 'agent-a', name: 'Agent A', role: 'sales_agent', status: 'active', availability: 'available', eligible: true, reason: 'available', lastHeartbeatAt: '2026-11-28T11:59:59Z', lastInteractionAt: '2026-11-28T11:59:50Z', assignments: { orders: 1, quotes: 2, chats: 0 } }],
  backlog: { orders: 3, quotes: 2, chats: 1 }, eligibleUsers: { sales: 1, support: 0, buying: 0, finance: 0 },
  recentAssignments: [{ id: 'event-a', recordType: 'order', recordId: 'order-exact', staffId: 'agent-a', staffName: 'Agent A', assignedAt: '2026-11-28T11:00:00Z', sourceUrl: '/admin/orders?recordId=order-exact' }],
  limits: { staff: 500, staffTotal: 1, staffTruncated: false, assignments: 50, sweep: 20 }, note: 'Existing owners are preserved.',
}
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  return text(tree.props?.children)
}
const response = (value, status = 200) => Response.json(value, { status })
const flush = () => new Promise(resolve => setImmediate(resolve))
function fixture(handler) {
  const slots = [], effects = [], requests = []
  let cursor = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn) } },
  }
  const module = load('components/admin/work-routing-client.tsx', {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': { ArrowRight: 'ArrowRight', RefreshCw: 'RefreshCw', Users: 'Users', Workflow: 'Workflow' },
    '@/lib/work-routing-policy': policy,
  }, {
    window: { setInterval: () => 1, clearInterval: () => {} }, document: { visibilityState: 'visible' },
    fetch: async (url, init) => { const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request); return handler(request) },
  })
  const render = () => { cursor = 0; return module.WorkRoutingClient() }
  return {
    requests, render,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, label); button.props.onClick(); return flush() },
  }
}

test('routing loading failure cannot fabricate available users or empty backlog', async () => {
  const ui = fixture(() => response({ error: 'Routing storage unavailable.' }, 503))
  await ui.load()
  assert.match(text(ui.render()), /Routing storage unavailable/)
  assert.equal(nodes(ui.render(), 'table').length, 0)
  assert.ok(nodes(ui.render(), 'button').find(node => text(node) === 'Enable automatic assignment').props.disabled)
  assert.equal(ui.requests.length, 1)
})

test('enabling automatic assignment sends the exact stored settings version and reloads confirmed state', async () => {
  let enabled = false
  const ui = fixture(request => {
    if (request.method === 'PATCH') { enabled = request.payload.enabled; return response({ ...data, settings: { ...data.settings, enabled } }) }
    return response({ ...data, settings: { ...data.settings, enabled } })
  })
  await ui.load(); await ui.click('Enable automatic assignment'); await flush()
  const mutation = ui.requests.find(item => item.method)
  assert.equal(mutation.method, 'PATCH')
  assert.deepEqual(mutation.payload, { enabled: true, expectedUpdatedAt: data.settings.updatedAt })
  assert.match(text(ui.render()), /Automatic assignment enabled/)
  assert.equal(ui.requests.filter(item => item.method === 'POST').length, 0)
})

test('double clicks serialize routing setting changes', async () => {
  let release
  const ui = fixture(request => request.method ? new Promise(resolve => { release = () => resolve(response(data)) }) : response(data))
  await ui.load()
  const click = nodes(ui.render(), 'button').find(node => text(node) === 'Enable automatic assignment').props.onClick
  click(); click(); await flush()
  assert.equal(ui.requests.filter(item => item.method).length, 1)
  release(); await flush()
})

test('manual sweep is explicit, reports its actual result and links exact source records', async () => {
  const ui = fixture(request => request.method === 'POST' ? response({ checkedAt: data.checkedAt, enabled: true, assigned: 2, limit: 20, assignments: [{ recordType: 'order', recordId: 'a', staffId: 'agent-a' }, { recordType: 'quote', recordId: 'b', staffId: 'agent-a' }] }) : response({ ...data, settings: { ...data.settings, enabled: true } }))
  await ui.load(); await ui.click('Assign waiting work now'); await flush()
  assert.deepEqual(ui.requests.find(item => item.method === 'POST').payload, { action: 'sweep' })
  assert.match(text(ui.render()), /2 items assigned in this check/)
  assert.equal(nodes(ui.render(), 'Link').find(node => text(node) === 'order-exact').props.href, '/admin/orders?recordId=order-exact')
})

test('a stale or uncertain setting action remains visible after the safe status refresh and is not retried', async () => {
  const ui = fixture(request => request.method ? response({ error: 'Settings changed. Refresh and review.' }, 409) : response(data))
  await ui.load(); await ui.click('Enable automatic assignment'); await flush()
  assert.match(text(ui.render()), /Settings changed. Refresh and review/)
  assert.match(text(ui.render()), /Automatic assignment paused/)
  assert.equal(ui.requests.filter(item => item.method).length, 1)
  assert.equal(ui.requests.length, 3)
})

test('routing history never turns a foreign supplied URL into an actionable admin link', async () => {
  const ui = fixture(() => response({ ...data, recentAssignments: [{ ...data.recentAssignments[0], sourceUrl: 'https://foreign.example/steal' }] }))
  await ui.load()
  assert.deepEqual(nodes(ui.render(), 'Link').map(node => node.props.href), ['/admin/order-operations'])
  assert.match(text(ui.render()), /order-exact/)
})

test('malformed staff rows fail the overview check before table rendering', async () => {
  const ui = fixture(() => response({ ...data, staff: [{ ...data.staff[0], assignments: null }] }))
  await ui.load()
  assert.match(text(ui.render()), /overview could not be verified/)
  assert.equal(nodes(ui.render(), 'table').length, 0)
})

test('invalid mutation responses never claim a confirmed setting or negative assignment count', async () => {
  const ui = fixture(request => request.method === 'PATCH' ? response({ success: true }) : request.method === 'POST' ? response({ enabled: true, assigned: -1, limit: 20, assignments: [] }) : response(data))
  await ui.load(); await ui.click('Enable automatic assignment'); await flush()
  assert.match(text(ui.render()), /saved routing setting could not be verified/)
  assert.doesNotMatch(text(ui.render()), /confirmed saved settings/)
  const enabled = fixture(request => request.method === 'POST' ? response({ enabled: true, assigned: -1, limit: 20, assignments: [] }) : response({ ...data, settings: { ...data.settings, enabled: true } }))
  await enabled.load(); await enabled.click('Assign waiting work now'); await flush()
  assert.match(text(enabled.render()), /assignment result was not confirmed/)
  assert.doesNotMatch(text(enabled.render()), /-1 items assigned/)
})
