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
const contact = { key, name: 'Alice Customer', email: 'alice@example.test', phone: null, company: null, manual: false, manualId: null, manualUpdatedAt: null, manualValues: null, origin: 'source', ownerId: null, ownerName: null, ordersCount: 1, leadsCount: 0, paidTotal: 125, lastActivity: '2026-11-28T12:00:00Z' }
const owner = { id: 'staff-one', name: 'Sam Agent', role: 'sales_agent' }
const task = { id: '00000000-0000-4000-8000-000000000001', contactKey: key, title: 'Check shipment', ownerId: owner.id, ownerName: owner.name, status: 'open', dueAt: null, sourceType: 'order', sourceId: 'order-one', sourceUrl: '/admin/orders?recordId=order-one', createdAt: '2026-11-28T12:00:00Z', updatedAt: '2026-11-28T12:00:00Z', completedAt: null }
const order = { id: 'order-one', contactKey: key, orderNumber: 'AUA-1', status: 'paid', totalAmount: 125, createdAt: task.createdAt, updatedAt: task.updatedAt, sourceUrl: '/admin/orders?recordId=order-one' }
const lead = { id: '7', contactKey: key, reference: 'Lead 7', part: 'Ford engine', status: 'new', quoteAmount: null, createdAt: task.createdAt, updatedAt: task.updatedAt, sourceUrl: '/admin/quotes?recordId=7' }
const detail = { requestedKey: key, resolution: { requestedKey: key, canonicalKey: key, alias: false, reason: 'source_key' }, contact, orders: [order], leads: [], tasks: [task], notes: [], checkedAt: task.updatedAt, limits: { leads: 100, orders: 100, tasks: 100, notes: 100 }, truncated: { leads: false, orders: false, tasks: false, notes: false } }
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
function snapshot(view = 'contacts') { return { available: true, view, checkedAt: task.updatedAt, currency: 'USD', items: view === 'contacts' ? [contact] : view === 'tasks' ? [task] : view === 'orders' ? [order] : [lead], summary: { contacts: 1, leads: 1, orders: 1, openTasks: 1, overdueTasks: 0 }, owners: [owner], pipeline: [{ status: 'new', count: 1 }], pagination: { page: 1, pageSize: 25, total: 1, hasMore: false }, sourceUrl: '/admin/crm', note: 'Source records and CRM follow-ups are separate.' } }
function loadTs(path) {
  const module = { exports: {} }
  new Function('module', 'exports', ts.transpileModule(readFileSync(resolve(__dirname, path), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)(module, module.exports)
  return module.exports
}
function loadOptions() {
  const module = { exports: {} }
  new Function('module', 'exports', ts.transpileModule(readFileSync(resolve(__dirname, '../lib/crm-activity-options.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)(module, module.exports)
  return module.exports
}
function fixture(handler, options = {}) {
  const slots = [], effects = [], requests = []
  let cursor = 0, initialQuery = options.initialQuery
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { const cleanup = slots[i]?.cleanup; slots[i] = { deps }; effects.push(() => { cleanup?.(); slots[i].cleanup = fn() }) } },
  }
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../components/admin/crm-client.tsx'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const modules = {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': Object.fromEntries(['Plus', 'RefreshCw', 'Search', 'ClipboardList', 'Phone', 'ArrowUpRight', 'X'].map(name => [name, name])),
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription'].map(name => [name, name])),
    // shadcn/ui primitives render their native element, so tests find and use them like plain controls.
    '@/components/ui/badge': { Badge: ({ variant, ...props }) => jsx('span', props) },
    '@/components/ui/button': { Button: ({ variant, size, ...props }) => jsx('button', props) },
    '@/components/ui/input': { Input: props => jsx('input', props) },
    '@/components/ui/textarea': { Textarea: props => jsx('textarea', props) },
    '@/lib/crm-activity-options': loadOptions(),
    '@/lib/justcall-dialer': loadTs('../lib/justcall-dialer.ts'),
  }
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request)
    const custom = handler?.(request, requests)
    if (custom !== undefined) return custom
    if (url.includes('/contacts/')) return response(detail)
    if (url.includes('/tasks/')) return response({ task, checkedAt: task.updatedAt, scope: new URL(url, 'https://example.test').searchParams.get('scope') || 'operational' })
    return response(snapshot(new URL(url, 'https://example.test').searchParams.get('view') || 'contacts'))
  }
  new Function('require', 'module', 'exports', 'fetch', 'window', code)(name => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, fetch, { location: { search: options.locationSearch || '' } })
  const render = () => { cursor = 0; return module.exports.CrmClient({ initialQuery }) }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    requests, render, flush,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    async navigate(query) { initialQuery = query; render(); for (const effect of effects.splice(0)) effect(); await flush() },
    async click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, `button ${label}`); button.props.onClick(); await flush() },
    async clickLabel(label) { const button = nodes(render(), 'button').find(node => node.props['aria-label'] === label); assert.ok(button, `button ${label}`); button.props.onClick(); await flush() },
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

test('every CRM table cell has a native keyboard action to the exact contact, source record or task', async () => {
  const ui = fixture(); await ui.load()
  for (const tab of ['Contacts', 'Lead pipeline', 'Orders', 'Follow-up tasks']) {
    await ui.click(tab)
    const table = nodes(ui.render(), 'tbody')[0], cells = [...nodes(table, 'th'), ...nodes(table, 'td')]
    assert.ok(cells.length >= 7, tab)
    for (const cell of cells) {
      const actions = [...nodes(cell, 'button'), ...nodes(cell, 'Link')]
      assert.equal(actions.length, 1, `${tab}: ${text(cell)}`)
      const action = actions[0]
      assert.match(action.props.className, /focus-visible/)
      if (action.type === 'button') assert.equal(action.props.type, 'button')
      else { assert.equal(action.props.target, undefined); assert.match(action.props.href, /^\/admin\/(?:orders|quotes)\?recordId=/) }
    }
  }
  assert.equal(ui.requests.some(request => request.method), false)
})

test('source-only contacts and calculated values open evidence without a fictitious manual editor', async () => {
  const ui = fixture(); await ui.load(); await ui.clickLabel('Review email for Alice Customer')
  assert.match(text(ui.render()), /identity comes from source customer records/)
  assert.equal(nodes(ui.render(), 'button').some(node => text(node) === 'Edit manual contact'), false)
  assert.ok(nodes(ui.render(), 'Link').some(node => node.props.href === order.sourceUrl))
  await ui.clickLabel('Review paid-order total for Alice Customer')
  assert.match(text(ui.render()), /paid-order totals, source identity and activity timestamps are read-only/)
  assert.equal(nodes(ui.render(), 'input').some(node => ['paidTotal', 'lastActivity', 'ordersCount', 'key'].includes(node.props.name)), false)
  assert.equal(ui.requests.some(request => request.method), false)
})

const manual = { id: '22222222-2222-4222-8222-222222222222', name: 'Manual Alice', email: null, phone: '+1 555 010 0100', company: 'Original company', updatedAt: '2026-11-28T11:00:00.000Z' }
const mixedContact = (profile = manual) => ({ ...contact, manual: true, manualId: profile.id, manualUpdatedAt: profile.updatedAt, manualValues: profile, origin: 'mixed' })
function manualFixture(handler) {
  let profile = manual
  return fixture(request => {
    if (handler) { const result = handler(request); if (result !== undefined) return result }
    if (request.method === 'PATCH') {
      profile = { ...profile, ...request.payload.patch, updatedAt: '2026-11-28T14:00:00.000Z' }
      return response({ success: true, contact: mixedContact(profile), manual: profile, changed: true, sourceRecordsChanged: false, rekeyed: false })
    }
    if (request.url.includes('/contacts/')) return response({ ...detail, contact: mixedContact(profile) })
    return response({ ...snapshot(), items: [mixedContact(profile)] })
  })
}

test('manual contact editor uses only manualValues and saves changed fields with the exact server version', async () => {
  const ui = manualFixture(); await ui.load(); await ui.clickLabel('Edit email for Alice Customer')
  assert.equal(nodes(ui.render(), 'Dialog')[1].props.open, true)
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'name').props.value, 'Manual Alice')
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'email').props.value, '', 'Source email fallback must not become a manual value')
  ui.change('company', 'Reviewed company'); assert.equal(ui.requests.some(request => request.method), false)
  await ui.submit()
  assert.deepEqual(ui.requests.find(request => request.method === 'PATCH').payload, { action: 'update_contact', id: manual.id, expectedUpdatedAt: manual.updatedAt, patch: { company: 'Reviewed company' } })
  assert.match(text(ui.render()), /Manual contact details saved/)
  assert.equal(ui.requests.some(request => /orders|quotes/.test(request.url)), false)
})

test('manual contact Cancel discards edits without autosave and reopening restores the authoritative values', async () => {
  const ui = manualFixture(); await ui.load(); await ui.clickLabel('Edit customer name for Alice Customer')
  ui.change('name', 'Unsaved name'); ui.change('email', 'unsaved@example.test'); await ui.click('Cancel')
  assert.equal(nodes(ui.render(), 'Dialog')[1].props.open, false)
  await ui.click('Edit manual contact')
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'name').props.value, manual.name)
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'email').props.value, '')
  assert.equal(ui.requests.some(request => request.method), false)
  await ui.submit(); assert.equal(ui.requests.some(request => request.method), false, 'Unchanged profile should not cause a write')
})

test('manual contact server conflicts preserve the entered values and require a successful authoritative read before further saves', async () => {
  let conflict = false, readsFail = false
  const ui = manualFixture(request => {
    if (request.method === 'PATCH') { conflict = true; return response({ error: 'This manual contact changed. Reload the saved version.', code: 'CRM_CONTACT_STALE' }, 409) }
    if (readsFail && conflict) return response({ error: 'CRM read unavailable' }, 503)
  })
  await ui.load(); await ui.clickLabel('Edit company for Alice Customer'); ui.change('company', 'Unsaved review'); await ui.submit()
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'company').props.value, 'Unsaved review')
  assert.match(text(ui.render()), /This manual contact changed/)
  await ui.submit(); assert.equal(ui.requests.filter(request => request.method === 'PATCH').length, 1)
  readsFail = true; await ui.click('Close & check current records')
  assert.match(text(ui.render()), /New saves remain blocked/)
  assert.equal(nodes(ui.render(), 'button').find(node => text(node).trim() === 'Create contact').props.disabled, true)
  readsFail = false; await ui.click('Check current records')
  assert.doesNotMatch(text(ui.render()), /New saves remain blocked/)
})

test('a mismatched manual save receipt is uncertain rather than a claimed successful update', async () => {
  const ui = manualFixture(request => request.method === 'PATCH' ? response({ success: true, contact: mixedContact(), manual: { ...manual, id: '33333333-3333-4333-8333-333333333333' }, sourceRecordsChanged: false, rekeyed: false }) : undefined)
  await ui.load(); await ui.clickLabel('Edit company for Alice Customer'); ui.change('company', 'Changed'); await ui.submit()
  assert.match(text(ui.render()), /manual contact save could not be verified/); assert.doesNotMatch(text(ui.render()), /Manual contact details saved/)
  await ui.submit(); assert.equal(ui.requests.filter(request => request.method === 'PATCH').length, 1)
})

test('task audit cells show read-only identity and timestamps while editable cells focus their actual fields', async () => {
  const ui = fixture(); await ui.load(); await ui.click('Follow-up tasks'); await ui.clickLabel('Review updated for Check shipment')
  assert.match(text(ui.render()), /Read-only identity and saved timestamps/)
  assert.match(text(ui.render()), /Completion time is recorded by the server/)
  assert.equal(nodes(ui.render(), 'input').some(node => ['id', 'updatedAt', 'completedAt'].includes(node.props.name)), false)
  await ui.click('Cancel'); await ui.clickLabel('Edit owner for Check shipment')
  const form = nodes(ui.render(), 'form').find(node => node.props['aria-label'] === 'Save CRM contact or task'), content = nodes(ui.render(), 'DialogContent')[1]
  let selected, focused = false
  form.props.ref.current = { querySelector(selector) { selected = selector; return { focus() { focused = true } } } }
  content.props.onOpenAutoFocus({ preventDefault() {} })
  assert.equal(selected, '[data-editor-field="ownerId"]'); assert.equal(focused, true)
  assert.equal(ui.requests.some(request => request.method), false)
})

test('contact and task deep links use exact verified APIs, preserve scope and update on query navigation', async () => {
  const ui = fixture(undefined, { initialQuery: `contactKey=${encodeURIComponent(key)}` }); await ui.load()
  assert.ok(ui.requests.some(request => request.url === `/api/admin/crm/contacts/${encodeURIComponent(key)}?scope=operational`))
  await ui.navigate(`taskId=${task.id}&scope=all`)
  assert.ok(ui.requests.some(request => request.url === `/api/admin/crm/tasks/${task.id}?scope=all`))
  assert.equal(nodes(ui.render(), 'Dialog')[1].props.open, true)
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'title').props.value, task.title)
  assert.ok(nodes(ui.render(), 'button').some(node => text(node).trim() === 'Follow-up tasks' && node.props['aria-pressed'] === true))
  await ui.navigate(`contactKey=${encodeURIComponent(key)}&scope=all`)
  assert.equal(nodes(ui.render(), 'Dialog')[1].props.open, false); assert.equal(nodes(ui.render(), 'Dialog')[0].props.open, true)
})

test('task deep links never substitute the first indexed task for a missing or mismatched exact record', async () => {
  for (const result of [response({ error: 'Task not found in this scope.' }, 404), response({ task: { ...task, id: '33333333-3333-4333-8333-333333333333' }, checkedAt: task.updatedAt, scope: 'operational' })]) {
    const ui = fixture(request => request.url.includes('/tasks/') ? result : undefined, { locationSearch: `?taskId=${task.id}` })
    await ui.load()
    assert.equal(nodes(ui.render(), 'Dialog')[1].props.open, false)
    assert.match(text(ui.render()), /Task not found|exact linked task could not be verified/)
    assert.equal(ui.requests.some(request => request.method), false)
  }
})

test('the Next CRM page forwards allowlisted query state and remounts the selected record on soft navigation', async () => {
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../app/admin/crm/page.tsx'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }, modules = { 'next/navigation': { redirect() { throw Error('unexpected redirect') } }, '@/lib/admin-auth': { getAdminSession: async () => ({ email: 'owner@example.test' }) }, '@/components/admin/crm-client': { CrmClient: 'CrmClient' }, 'react/jsx-runtime': { jsx: (type, props, key) => ({ type, props, key }) } }
  new Function('require', 'module', 'exports', code)(name => modules[name], module, module.exports)
  const first = await module.exports.default({ searchParams: Promise.resolve({ contactKey: key, scope: 'all', ignored: 'not-forwarded' }) })
  const second = await module.exports.default({ searchParams: Promise.resolve({ taskId: task.id }) })
  assert.equal(first.type, 'CrmClient'); assert.equal(first.key, first.props.initialQuery)
  assert.equal(new URLSearchParams(first.props.initialQuery).get('contactKey'), key)
  assert.equal(new URLSearchParams(first.props.initialQuery).has('ignored'), false)
  assert.notEqual(first.key, second.key); assert.equal(new URLSearchParams(second.props.initialQuery).get('taskId'), task.id)
})

const tagged = { id: '00000000-0000-4000-8000-0000000000aa', label: 'Hot lead' }
const activityDetail = {
  ...detail, tags: [tagged],
  calls: [{ id: 'call-1', disposition: 'voicemail', dispositionLabel: 'Left voicemail', note: 'Asked for a callback', callbackTaskId: null, actorName: 'Sam Agent', createdAt: '2026-11-28T13:00:00Z' }],
  taskHistory: [{ id: 'hist-1', taskId: task.id, action: 'snoozed', fromDueAt: '2026-11-28T12:00:00Z', toDueAt: '2026-11-28T13:00:00Z', fromStatus: 'open', toStatus: 'open', timezone: 'America/New_York', actorName: 'Sam Agent', createdAt: '2026-11-28T12:30:00Z' }],
  tagHistory: [{ id: 'tag-hist-1', tagId: tagged.id, tagLabel: 'Hot lead', action: 'added', actorName: 'Sam Agent', createdAt: '2026-11-28T12:10:00Z' }],
}
const withActivity = (save = () => undefined) => request => request.url.includes('/contacts/') ? response(activityDetail) : save(request)

test('contact tags show as badges, add by name and remove by exact tag ID', async () => {
  const ui = fixture(withActivity(request => request.method === 'POST' ? response({ success: true, tag: tagged, created: false }) : undefined))
  await ui.load(); await ui.click('Alice Customer')
  assert.ok(nodes(ui.render(), 'span').some(node => text(node).includes('Hot lead')))
  ui.change('tagLabel', 'Engine swap'); await ui.submit('Add CRM contact tag')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').at(-1).payload, { action: 'add_tag', tag: { contactKey: key, label: 'Engine swap' } })
  await ui.clickLabel('Remove tag Hot lead')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').at(-1).payload, { action: 'remove_tag', tag: { contactKey: key, tagId: tagged.id } })
  assert.match(text(ui.render()), /Tag removed from this contact/)
})

test('logging a call sends the outcome and note, and a callback needs a time, timezone and owner', async () => {
  const saved = { id: 'call-2', disposition: 'callback', dispositionLabel: 'Callback requested', note: '', callbackTaskId: task.id, actorName: 'Sam Agent', createdAt: task.createdAt }
  const ui = fixture(withActivity(request => request.method === 'POST' ? response({ success: true, call: saved, task }) : undefined))
  await ui.load(); await ui.click('Alice Customer')
  ui.change('callDisposition', 'answered'); ui.change('callNote', 'Confirmed the engine code'); await ui.submit('Log CRM call')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').at(-1).payload, { action: 'log_call', call: { contactKey: key, disposition: 'answered', note: 'Confirmed the engine code', callback: null } })

  await ui.click('Alice Customer')
  ui.change('callDisposition', 'callback'); ui.change('callbackTimezone', 'America/Chicago')
  const before = ui.requests.length
  await ui.submit('Log CRM call')
  assert.equal(ui.requests.length, before, 'no request without a callback owner'); assert.match(text(ui.render()), /Choose who will make the callback/)
  ui.change('callbackOwner', owner.id); await ui.submit('Log CRM call')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').at(-1).payload.call.callback, { schedule: { preset: 'tomorrow', timezone: 'America/Chicago' }, ownerId: owner.id })
  assert.match(text(ui.render()), /callback follow-up created\. Nothing was sent to the customer/)

  await ui.click('Alice Customer')
  ui.change('callbackPreset', 'custom'); ui.change('callbackOwner', owner.id); await ui.submit('Log CRM call')
  assert.match(text(ui.render()), /Choose the callback date and time/)
  ui.change('callbackLocal', '2026-12-01T09:30'); await ui.submit('Log CRM call')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').at(-1).payload.call.callback.schedule.localDateTime, '2026-12-01T09:30')
})

test('open follow-ups snooze by preset with the loaded version', async () => {
  const ui = fixture(withActivity(request => request.method === 'PATCH' ? response({ success: true, task }) : undefined))
  await ui.load(); await ui.click('Alice Customer')
  ui.change(`snooze-${task.id}`, 'tomorrow'); await ui.submit(`Snooze ${task.title}`)
  const patch = ui.requests.find(request => request.method === 'PATCH').payload
  assert.equal(patch.action, 'snooze_task'); assert.equal(patch.id, task.id); assert.equal(patch.expectedUpdatedAt, task.updatedAt); assert.equal(patch.schedule.preset, 'tomorrow')
  assert.match(text(ui.render()), /Follow-up snoozed/)
})

test('activity history lists calls, follow-up moves and tag changes newest first', async () => {
  const ui = fixture(withActivity()); await ui.load(); await ui.click('Alice Customer')
  const history = nodes(ui.render(), 'ol')[0]
  assert.ok(history, 'history list')
  const entries = nodes(history, 'li')
  assert.deepEqual(entries.map(node => text(nodes(node, 'p')[0]).trim()), ['Call · Left voicemail', 'Follow-up snoozed', 'Tag added · Hot lead'])
  assert.match(text(entries[1]), /America\/New_York/)
})

test('the contact index can be filtered by tag', async () => {
  const ui = fixture(request => request.url.startsWith('/api/admin/crm?') ? response({ ...snapshot(new URL(request.url, 'https://example.test').searchParams.get('view') || 'contacts'), tags: [{ ...tagged, contacts: 1 }] }) : undefined)
  await ui.load()
  ui.change('tagFilter', tagged.id); await ui.flush()
  assert.equal(new URL(ui.requests.at(-1).url, 'https://example.test').searchParams.get('tag'), tagged.id)
  await ui.click('Orders')
  assert.equal(new URL(ui.requests.at(-1).url, 'https://example.test').searchParams.get('tag'), null, 'other views ignore the contact tag filter')
})

const justcallCall = { id: '9001', contactNumber: '15550101234', direction: 'outgoing', callType: 'Answered', disposition: 'Sales: Follow Up', agentName: 'Agent One', agentEmail: 'agent@example.test', lineNumber: '+18005550000', calledAt: '2026-11-28T14:00:00Z', durationSeconds: 125, lastSyncedAt: '2026-11-28T15:00:00Z' }
const phoneDetail = (justcall) => ({ ...activityDetail, contact: { ...contact, phone: '555-010-1234' }, justcall })

test('a contact with a full phone number opens the JustCall dialer in a new tab and nothing is sent', async () => {
  const ui = fixture(request => request.url.includes('/contacts/') ? response(phoneDetail({ configured: false, available: true, calls: [], lastSyncedAt: null })) : undefined)
  await ui.load(); await ui.click('Alice Customer')
  const link = nodes(ui.render(), 'a').find(node => text(node).trim() === 'Call in JustCall')
  assert.ok(link, 'dialer link')
  assert.equal(link.props.href, 'https://app.justcall.io/dialer?numbers=%2B15550101234')
  assert.equal(link.props.target, '_blank'); assert.match(link.props.rel, /noopener/)
  const sync = nodes(ui.render(), 'button').find(node => text(node).trim() === 'Sync JustCall calls')
  assert.equal(sync.props.disabled, true, 'sync needs the API connection')
  assert.match(text(ui.render()), /JUSTCALL_API_KEY and JUSTCALL_API_SECRET/)
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
})

test('syncing JustCall posts the contact and scope, then lists the saved calls in the dialog and history', async () => {
  let synced = false
  const ui = fixture(request => {
    if (request.url.endsWith('/justcall')) { synced = true; return response({ success: true, contactKey: key, numbersChecked: ['15550101234'], numbersSkipped: 0, received: 3, saved: 1, added: 1, unmatched: 2, complete: true, checkedAt: '2026-11-28T15:00:00Z', justcall: { configured: true, available: true, calls: [justcallCall], lastSyncedAt: justcallCall.lastSyncedAt } }) }
    if (request.url.includes('/contacts/')) return response(phoneDetail({ configured: true, available: true, calls: synced ? [justcallCall] : [], lastSyncedAt: null }))
    return undefined
  })
  await ui.load(); await ui.click('Alice Customer')
  assert.match(text(ui.render()), /No JustCall calls saved for this contact yet/)
  await ui.click('Sync JustCall calls')
  const sync = ui.requests.find(request => request.url.endsWith('/justcall'))
  assert.equal(sync.url, `/api/admin/crm/contacts/${encodeURIComponent(key)}/justcall`)
  assert.equal(sync.method, 'POST'); assert.deepEqual(sync.payload, { scope: 'operational' })
  const page = text(ui.render())
  assert.match(page, /1 JustCall call matched this contact \(1 new\)\. 2 returned for a different number were not saved\. Nothing was dialled\./)
  const list = nodes(ui.render(), 'ul').find(node => node.props['aria-label'] === 'JustCall calls')
  assert.ok(list, 'JustCall call list')
  assert.match(text(list), /Outgoing call · Answered/); assert.match(text(list), /Sales: Follow Up · 2m 05s · Agent One/); assert.match(text(list), /JustCall call\s+9001/)
  const history = nodes(ui.render(), 'ol')[0]
  assert.equal(text(nodes(nodes(history, 'li')[0], 'p')[0]).trim(), 'JustCall · Outgoing call · Answered')
})

test('a failed JustCall sync shows the reason and leaves the workspace usable', async () => {
  const ui = fixture(request => {
    if (request.url.endsWith('/justcall')) return response({ error: 'JustCall rate limit reached. Wait a minute before syncing again.', code: 'JUSTCALL_RATE_LIMITED' }, 429)
    if (request.url.includes('/contacts/')) return response(phoneDetail({ configured: true, available: true, calls: [], lastSyncedAt: null }))
    return undefined
  })
  await ui.load(); await ui.click('Alice Customer')
  await ui.click('Sync JustCall calls')
  assert.match(text(ui.render()), /JustCall rate limit reached/)
  const sync = nodes(ui.render(), 'button').find(node => text(node).trim() === 'Sync JustCall calls')
  assert.equal(sync.props.disabled, false, 'a failed read does not lock saving')
})
