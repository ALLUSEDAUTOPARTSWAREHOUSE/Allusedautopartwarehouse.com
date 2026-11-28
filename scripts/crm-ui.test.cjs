const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(typeof tree.type === 'function' ? tree.type(tree.props) : null, type), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  return typeof tree.type === 'function' ? text(tree.type(tree.props)) : text(tree.props?.children)
}
const key = 'email:0123456789abcdef0123456789abcdef'
const contact = { key, name: 'Alice Customer', email: 'alice@example.test', phone: null, company: null, manual: false, ownerId: null, ownerName: null, ordersCount: 1, leadsCount: 0, paidTotal: 125, lastActivity: '2026-11-28T12:00:00Z' }
const owner = { id: 'staff-one', name: 'Sam Agent', role: 'sales_agent' }
const task = { id: '00000000-0000-4000-8000-000000000001', contactKey: key, title: 'Check shipment', ownerId: owner.id, ownerName: owner.name, status: 'open', dueAt: null, sourceType: 'order', sourceId: 'order-one', sourceUrl: '/admin/orders?recordId=order-one', createdAt: '2026-11-28T12:00:00Z', updatedAt: '2026-11-28T12:00:00Z', completedAt: null }
const order = { id: 'order-one', contactKey: key, orderNumber: 'AUA-1', status: 'paid', totalAmount: 125, createdAt: task.createdAt, updatedAt: task.updatedAt, sourceUrl: '/admin/orders?recordId=order-one' }
const detail = { requestedKey: key, resolution: { requestedKey: key, canonicalKey: key, alias: false, reason: 'source_key' }, contact, orders: [order], leads: [], tasks: [task], notes: [], checkedAt: task.updatedAt, limits: { leads: 100, orders: 100, tasks: 100, notes: 100 }, truncated: { leads: false, orders: false, tasks: false, notes: false } }
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
function snapshot(view = 'contacts') { return { available: true, view, checkedAt: task.updatedAt, currency: 'USD', items: view === 'contacts' ? [contact] : view === 'tasks' ? [task] : view === 'orders' ? [order] : [], summary: { contacts: 1, leads: 0, orders: 1, openTasks: 1, overdueTasks: 0 }, owners: [owner], pipeline: [{ status: 'new', count: 0 }], pagination: { page: 1, pageSize: 25, total: 1, hasMore: false }, sourceUrl: '/admin/crm', note: 'Source records and CRM follow-ups are separate.' } }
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
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../components/admin/crm-client.tsx'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const modules = {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': Object.fromEntries(['Plus', 'RefreshCw', 'Search', 'ClipboardList', 'Phone', 'ArrowUpRight'].map(name => [name, name])),
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription'].map(name => [name, name])),
  }
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request)
    const custom = handler?.(request, requests)
    if (custom !== undefined) return custom
    if (url.includes('/contacts/')) return response(detail)
    return response(snapshot(new URL(url, 'https://example.test').searchParams.get('view') || 'contacts'))
  }
  new Function('require', 'module', 'exports', 'fetch', code)(name => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, fetch)
  const render = () => { cursor = 0; return module.exports.CrmClient() }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    requests, render, flush,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    async click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, `button ${label}`); button.props.onClick(); await flush() },
    change(name, value) { const node = ['input', 'select', 'textarea'].flatMap(type => nodes(render(), type)).find(node => node.props.name === name); assert.ok(node, `input ${name}`); node.props.onChange({ target: { value } }) },
    async submit(label = 'Save CRM contact or task') { const form = nodes(render(), 'form').find(node => node.props['aria-label'] === label); assert.ok(form, `form ${label}`); await form.props.onSubmit({ preventDefault() {} }); await flush() },
  }
}

test('CRM read failure displays unavailable state without inventing totals or empty results', async () => {
  const ui = fixture(() => response({ error: 'CRM storage unavailable' }, 503)); await ui.load()
  assert.match(text(ui.render()), /CRM storage unavailable/)
  assert.doesNotMatch(text(ui.render()), /No matching contacts/)
  assert.doesNotMatch(text(ui.render()), /0 matching records/)
})

test('source records link to their exact ID and opening a contact uses its encoded key', async () => {
  const ui = fixture(); await ui.load(); await ui.click('Orders')
  assert.ok(nodes(ui.render(), 'Link').some(node => node.props.href === '/admin/orders?recordId=order-one'))
  await ui.click('Open contact')
  assert.equal(ui.requests.at(-1).url, `/api/admin/crm/contacts/${encodeURIComponent(key)}?scope=operational`)
  assert.match(text(ui.render()), /Alice Customer/)
})

test('CRM record scope is sent with index and detail reads and clears the previous selection', async () => {
  const ui = fixture(); await ui.load(); await ui.click('Alice Customer')
  ui.change('recordScope', 'test'); await ui.flush()
  assert.equal(new URL(ui.requests.at(-1).url, 'https://example.test').searchParams.get('scope'), 'test')
  await ui.click('Alice Customer')
  assert.match(ui.requests.at(-1).url, /\?scope=test$/)
})

test('CRM alias resolution requires exact requested and canonical identity evidence', async () => {
  const otherKey = 'email:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  let correct = false
  const ui = fixture(request => request.url.includes('/contacts/') ? response({ ...detail, contact: { ...contact, key: otherKey }, resolution: { requestedKey: key, canonicalKey: otherKey, alias: true, reason: correct ? 'current_unique_alias' : 'source_key' } }) : undefined)
  await ui.load(); await ui.click('Alice Customer')
  assert.match(text(ui.render()), /contact record could not be verified/)
  correct = true; await ui.click('Alice Customer')
  assert.doesNotMatch(text(ui.render()), /contact record could not be verified/)
})

test('contact creation requires a reachable identity and saves only the entered contact', async () => {
  const ui = fixture(request => request.method === 'POST' ? response({ success: true, contact }) : undefined)
  await ui.load(); await ui.click('Create contact'); ui.change('name', 'Alice Customer')
  await ui.submit(); assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  ui.change('email', 'alice@example.test'); await ui.submit()
  assert.deepEqual(ui.requests.find(request => request.method === 'POST').payload, { action: 'create_contact', contact: { name: 'Alice Customer', email: 'alice@example.test', phone: '', company: '' } })
  assert.ok(ui.requests.every(request => request.url.startsWith('/api/admin/crm')))
})

test('linked follow-up retains the actual contact, owner and source without rewriting the source order', async () => {
  const ui = fixture(request => request.method === 'POST' ? response({ success: true, task }) : undefined)
  await ui.load(); await ui.click('Alice Customer'); await ui.click('Create order follow-up')
  ui.change('title', 'Check shipment'); ui.change('ownerId', owner.id); await ui.submit()
  assert.deepEqual(ui.requests.find(request => request.method === 'POST').payload, { action: 'create_task', task: { contactKey: key, title: 'Check shipment', ownerId: owner.id, dueAt: null, sourceType: 'order', sourceId: order.id } })
  assert.ok(ui.requests.every(request => !request.url.includes('/operations')))
})

test('task edits carry the version and stale responses require a fresh read', async () => {
  const ui = fixture(request => request.method === 'PATCH' ? response({ error: 'Task changed; reload it.' }, 409) : undefined)
  await ui.load(); await ui.click('Follow-up tasks'); await ui.click('Check shipment'); ui.change('taskStatus', 'completed'); await ui.submit()
  const patch = ui.requests.find(request => request.method === 'PATCH').payload
  assert.equal(patch.id, task.id); assert.equal(patch.patch.expectedUpdatedAt, task.updatedAt); assert.equal(patch.patch.status, 'completed')
  assert.match(text(ui.render()), /Task changed; reload it/)
  assert.ok(nodes(ui.render(), 'button').some(node => text(node) === 'Close & check current records'))
})

test('uncertain creates cannot be automatically replayed as duplicate CRM tasks', async () => {
  const ui = fixture(request => { if (request.method === 'POST') throw new TypeError('response lost') })
  await ui.load(); await ui.click('Alice Customer'); await ui.click('Create order follow-up'); ui.change('title', 'Check shipment'); ui.change('ownerId', owner.id)
  await ui.submit(); await ui.submit()
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
  assert.match(text(ui.render()), /Check the latest records before repeating a save/)
})
