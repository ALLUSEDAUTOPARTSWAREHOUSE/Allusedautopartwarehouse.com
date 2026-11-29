const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  const expanded = typeof tree.type === 'function' ? tree.type(tree.props) : null
  return [...(tree.type === type ? [tree] : []), ...nodes(expanded, type), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  return typeof tree.type === 'function' ? text(tree.type(tree.props)) : text(tree.props?.children)
}
const config = {
  checkedAt: '2026-11-28T12:00:00Z', setupUrl: 'https://app.netlify.com/projects/test/env',
  justcall: { configured: true, credentials: [{ name: 'JUSTCALL_API_KEY', set: true }, { name: 'JUSTCALL_API_SECRET', set: true }], dashboardUrl: 'https://app.justcall.io/', credentialsUrl: 'https://justcall.io/developer/', docsUrl: 'https://developer.justcall.io/' },
  email: { provider: 'Resend', configured: true, credentials: [{ name: 'RESEND_API_KEY', set: true }], sender: 'team@example.test', senderMode: 'custom', receivingEnabled: false, dashboardUrl: 'https://resend.com/emails', domainsUrl: 'https://resend.com/domains', docsUrl: 'https://resend.com/docs' },
}
const ready = { section: 'calls', status: 'ready', checkedAt: config.checkedAt, message: 'Provider read succeeded.', items: [], pageSize: 20, hasMore: false, nextCursor: null, sourceUrl: 'https://app.justcall.io/', limitations: ['Recent provider records only.'] }
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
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
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '../components/admin/communications-client.tsx'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const modules = {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': Object.fromEntries(['ExternalLink', 'Loader2', 'Mail', 'Phone', 'RefreshCw'].map(name => [name, name])),
  }
  const fetch = async (url, init) => { const request = { url, ...init, payload: init?.body ? JSON.parse(init.body) : null }; requests.push(request); return init?.method === 'POST' ? handler(request) : response(config) }
  new Function('require', 'module', 'exports', 'fetch', code)(name => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, fetch)
  const render = () => { cursor = 0; return module.exports.CommunicationsClient() }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    requests, render, flush,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    async click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, `button ${label}`); button.props.onClick(); await flush() },
  }
}

test('configuration load does not automatically check providers or pretend a missing index is empty', async () => {
  const ui = fixture(() => response(ready)); await ui.load()
  assert.equal(ui.requests.length, 1)
  assert.equal(ui.requests[0].method, undefined)
  assert.match(text(ui.render()), /Not checked yet/)
  assert.doesNotMatch(text(ui.render()), /provider returned no records/i)
  assert.equal(nodes(ui.render(), 'input').length, 0, 'no secret entry fields')
})

test('successful empty provider read is distinct from a provider permission error', async () => {
  let reads = 0
  const ui = fixture(() => response(++reads === 1 ? ready : { ...ready, status: 'forbidden', items: null, message: 'API key cannot read this resource.' }))
  await ui.load(); await ui.click('Load / check calls')
  assert.match(text(ui.render()), /provider returned no records/i)
  await ui.click('Load / check calls')
  assert.match(text(ui.render()), /API key cannot read this resource/)
  assert.doesNotMatch(text(ui.render()), /provider returned no records/i)
  assert.doesNotMatch(text(ui.render()), /0 returned records/)
  assert.ok(nodes(ui.render(), 'div').some(node => node.props.role === 'alert'))
})

test('provider checks are serialized and send only the requested read section', async () => {
  let release
  const ui = fixture(() => new Promise(resolve => { release = () => resolve(response(ready)) }))
  await ui.load()
  const first = nodes(ui.render(), 'button').find(node => text(node).trim() === 'Load / check calls')
  first.props.onClick()
  const second = nodes(ui.render(), 'button').find(node => text(node).trim() === 'Check sender domains')
  assert.equal(second.props.disabled, true)
  second.props.onClick()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 1)
  assert.deepEqual(ui.requests[1].payload, { section: 'calls' })
  release(); await ui.flush()
})

test('next and previous pages use the provider cursor without inventing a historical total', async () => {
  const ui = fixture(request => response({ ...ready, hasMore: !request.payload.cursor, nextCursor: request.payload.cursor ? null : 'provider-page-2' }))
  await ui.load(); await ui.click('Load / check calls'); await ui.click('Next page')
  assert.deepEqual(ui.requests[2].payload, { section: 'calls', cursor: 'provider-page-2' })
  assert.match(text(ui.render()), /Page\s+2/)
  await ui.click('Previous page')
  assert.deepEqual(ui.requests[3].payload, { section: 'calls' })
  assert.match(text(ui.render()), /Page\s+1/)
})

test('unconfirmed network or invalid provider replies cannot retain a successful result', async () => {
  let reads = 0
  const ui = fixture(() => { if (++reads === 1) return response(ready); if (reads === 2) throw new TypeError('Network unavailable'); return response({ ...ready, section: 'sent' }) })
  await ui.load(); await ui.click('Load / check calls'); await ui.click('Load / check calls')
  assert.match(text(ui.render()), /Network unavailable/)
  assert.doesNotMatch(text(ui.render()), /Checked successfully/)
  await ui.click('Load / check calls')
  assert.match(text(ui.render()), /provider result could not be verified/i)
  assert.doesNotMatch(text(ui.render()), /Checked successfully/)
})
