const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const test = require('node:test')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ').replace(/\s+/g, ' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? text(tree.props?.children) : String(tree)
}
function compile(path, modules, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => { if (!(name in modules)) throw Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = compile('lib/work-routing-policy.ts', { zod: require('zod') })
const chatId = '11111111-1111-4111-8111-111111111111'
const checkedAt = '2026-11-28T12:00:00Z'
const chat = { id: chatId, customerName: 'Assigned customer', status: 'open', unreadForStaff: true, createdAt: checkedAt, assignedAt: checkedAt, lastMessageAt: checkedAt, sourceUrl: `/staff/support?chatId=${chatId}` }
const message = { id: 'customer-message', sender: 'customer', body: 'Will this engine fit?', createdAt: checkedAt }
const response = (value, status = 200) => ({ ok: status < 400, status, json: async () => value })
const flush = () => new Promise(resolve => setImmediate(resolve))

function fixture({ kind = 'thread', handler, storage = new Map(), total = 1 } = {}) {
  const slots = [], effects = [], requests = [], cache = new Map()
  let cursor = 0, uuid = 0, changed = 0
  let detail = { checkedAt, conversation: { ...chat }, messages: [message], messageLimit: 100, hasMore: false }
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn) } },
    useSyncExternalStore(_subscribe, snapshot) { cursor++; return snapshot() },
  }
  const swr = (key, fetcher) => {
    if (!cache.has(key)) {
      const state = { data: undefined, error: undefined, isLoading: true, isValidating: false }
      state.mutate = async () => {
        state.isValidating = true
        try { state.data = await fetcher(key); state.error = undefined; return state.data }
        catch (failure) { state.error = failure; throw failure }
        finally { state.isLoading = false; state.isValidating = false }
      }
      cache.set(key, state)
      void state.mutate().catch(() => undefined)
    }
    return cache.get(key)
  }
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }
    requests.push(request)
    const custom = handler?.(request, value => { detail = value }, detail)
    if (custom !== undefined) return custom
    if (request.method === 'POST') {
      const { action } = request.payload
      if (action === 'mark_read') detail = { ...detail, conversation: { ...detail.conversation, unreadForStaff: false } }
      if (action === 'set_status') detail = { ...detail, conversation: { ...detail.conversation, status: request.payload.status } }
      if (action === 'reply') detail = { ...detail, conversation: { ...detail.conversation, status: 'open' }, messages: [...detail.messages, { id: request.payload.requestId, body: request.payload.body, sender: 'admin', createdAt: checkedAt }] }
      return response({ saved: true, duplicate: false, messageId: action === 'reply' ? request.payload.requestId : null, checkedAt })
    }
    if (url.includes('/chats?')) {
      const page = Number(new URL(url, 'https://example.test').searchParams.get('page'))
      return response({ checkedAt, conversations: page <= Math.ceil(total / 25) ? [detail.conversation] : [], pagination: { page, pageSize: 25, total, hasMore: page * 25 < total } })
    }
    return response(detail)
  }
  const window = { sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} }
  const module = compile('components/staff/assigned-chat-workspace.tsx', {
    react, 'next/link': { __esModule: true, default: 'Link' }, swr: { __esModule: true, default: swr },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, '@/lib/work-routing-policy': policy,
    'lucide-react': Object.fromEntries(['CheckCheck', 'ChevronLeft', 'ChevronRight', 'MessageSquare', 'RefreshCw', 'Send'].map(name => [name, name])),
  }, { fetch, window, crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` } })
  const props = { staffId: 'support-one', selectedChatId: chatId, id: chatId, onChanged: () => changed++ }
  const render = () => { cursor = 0; return (kind === 'thread' ? module.AssignedChatThread : module.AssignedChatWorkspace)(props) }
  const settle = async () => { for (let i = 0; i < 4; i++) { render(); for (const effect of effects.splice(0)) effect(); await flush() } }
  return {
    requests, storage, render, settle, get changed() { return changed },
    async load() { await settle() },
    async click(label) { const node = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(node, `button ${label}`); assert.equal(Boolean(node.props.disabled), false, `button ${label} enabled`); node.props.onClick(); await settle() },
    changeReply(value) { const textarea = nodes(render(), 'textarea')[0]; assert.equal(Boolean(textarea.props.disabled), false); textarea.props.onChange({ target: { value } }) },
    async submit() { const form = nodes(render(), 'form')[0]; form.props.onSubmit({ preventDefault() {} }); await settle() },
    async filter(value) { nodes(render(), 'select')[0].props.onChange({ target: { value } }); await settle() },
  }
}

test('support index uses assigned API pagination and exact internal conversation links', async () => {
  const ui = fixture({ kind: 'workspace', total: 26 }); await ui.load()
  assert.equal(ui.requests[0].url, '/api/staff/chats?status=open&page=1&pageSize=25')
  assert.ok(nodes(ui.render(), 'Link').some(node => node.props.href === `/staff/support?chatId=${chatId}` && node.props.target === undefined))
  assert.match(text(ui.render()), /26 matching chats/)
  await ui.click('Next'); assert.match(ui.requests.at(-1).url, /page=2/)
  assert.ok(nodes(ui.render(), 'button').find(node => text(node).trim() === 'Next').props.disabled)
  await ui.filter('closed'); assert.equal(ui.requests.at(-1).url, '/api/staff/chats?status=closed&page=1&pageSize=25')
  assert.ok(ui.requests.every(row => row.url.startsWith('/api/staff/chats')))
})

test('index failures and invalid totals do not masquerade as no assigned chats', async () => {
  for (const reply of [response({ error: 'Assigned chat storage is unavailable.' }, 503), response({ checkedAt, conversations: [], pagination: { page: 1, pageSize: 25, total: -1, hasMore: false } })]) {
    const ui = fixture({ kind: 'workspace', handler: () => reply }); await ui.load()
    assert.match(text(ui.render()), /unavailable|could not be verified/)
    assert.doesNotMatch(text(ui.render()), /No open chats|0 matching chats/)
  }
})

test('opening exact assigned chat records read once, while refreshes never send a customer reply', async () => {
  const ui = fixture(); await ui.load(); await ui.click('Refresh conversation')
  assert.equal(ui.requests.filter(row => row.payload?.action === 'mark_read').length, 1)
  assert.equal(ui.requests.filter(row => row.payload?.action === 'reply').length, 0)
  assert.ok(ui.requests.every(row => row.url === `/api/staff/chats/${chatId}`))
  assert.match(text(ui.render()), /Will this engine fit/)
  assert.ok(ui.changed > 0)
})

test('reply validates length and sends only entered text with a persistent message UUID', async () => {
  const ui = fixture(); await ui.load(); ui.changeReply('x'.repeat(2001)); await ui.submit()
  assert.equal(ui.requests.filter(row => row.payload?.action === 'reply').length, 0)
  ui.changeReply('  Please confirm your VIN.  '); await ui.submit()
  const sent = ui.requests.find(row => row.payload?.action === 'reply')
  assert.deepEqual(Object.keys(sent.payload).sort(), ['action', 'body', 'requestId'])
  assert.equal(sent.payload.body, 'Please confirm your VIN.')
  assert.equal(policy.staffChatIdSchema.safeParse(sent.payload.requestId).success, true)
  assert.equal(ui.storage.size, 0)
  assert.match(text(ui.render()), /Reply saved in this conversation/)
  assert.equal(nodes(ui.render(), 'textarea')[0].props.value, '')
})

test('uncertain reply keeps the exact ID and body, blocks fresh sends, and safely confirms an existing message', async () => {
  let replies = 0
  const ui = fixture({ handler: request => {
    if (request.payload?.action !== 'reply') return
    if (++replies === 1) throw new TypeError('lost response')
    return response({ saved: true, duplicate: true, messageId: request.payload.requestId, checkedAt })
  } })
  await ui.load(); ui.changeReply('I can check that for you.'); await ui.submit(); await ui.submit()
  assert.equal(replies, 1)
  assert.ok(nodes(ui.render(), 'textarea')[0].props.disabled)
  assert.equal(ui.storage.size, 1)
  await ui.click('Retry same reply')
  const sent = ui.requests.filter(row => row.payload?.action === 'reply')
  assert.equal(sent[0].body, sent[1].body)
  assert.match(text(ui.render()), /already saved. No second message/)
  assert.equal(ui.storage.size, 0)
})

test('a remounted view recovers an uncertain reply without automatically resending it', async () => {
  const storage = new Map()
  const first = fixture({ storage, handler: request => { if (request.payload?.action === 'reply') throw Error('offline') } })
  await first.load(); first.changeReply('Checking order fitment.'); await first.submit()
  const pending = first.requests.find(row => row.payload?.action === 'reply').payload
  const recovered = fixture({ storage }); await recovered.load()
  assert.equal(recovered.requests.filter(row => row.payload?.action === 'reply').length, 0)
  assert.equal(nodes(recovered.render(), 'textarea')[0].props.value, pending.body)
  await recovered.click('Retry same reply')
  assert.deepEqual(recovered.requests.find(row => row.payload?.action === 'reply').payload, pending)
})

test('wrong message acknowledgements remain uncertain and removed assignment hides messages and disables reply', async () => {
  let denied = false
  const ui = fixture({ handler: request => {
    if (request.payload?.action === 'reply') return response({ saved: true, duplicate: false, messageId: chatId, checkedAt })
    if (!request.method && denied) return response({ error: 'Assigned conversation not found.' }, 404)
  } })
  await ui.load(); ui.changeReply('A real reply'); await ui.submit()
  assert.match(text(ui.render()), /Reply confirmation is pending/)
  denied = true; await ui.click('Refresh conversation')
  assert.match(text(ui.render()), /Assigned conversation not found/)
  assert.doesNotMatch(text(ui.render()), /Will this engine fit/)
  assert.ok(nodes(ui.render(), 'button').find(node => text(node) === 'Retry same reply').props.disabled)
})

test('chat status and history limits reflect server confirmations without inventing unread counts', async () => {
  const ui = fixture({ handler: (request, update, current) => {
    if (!request.method) return response({ ...current, hasMore: true })
  } }); await ui.load(); await ui.click('Close chat')
  assert.deepEqual(ui.requests.find(row => row.payload?.action === 'set_status').payload, { action: 'set_status', status: 'closed' })
  assert.match(text(ui.render()), /Conversation status saved as closed/)
  assert.match(text(ui.render()), /latest 100 messages/)
  assert.ok(nodes(ui.render(), 'button').some(node => text(node) === 'Reopen chat'))
})

test('support page verifies staff before parsing exact chat IDs and redirects all-access users', async () => {
  let staff = null
  const page = compile('app/staff/support/page.tsx', {
    '@/components/admin/fulfillment-console': { FulfillmentConsole: 'Fulfillment' }, '@/components/admin/assistant-panel': { AssistantPanel: 'Assistant' }, '@/components/staff/assigned-chat-workspace': { AssignedChatWorkspace: 'AssignedChats' },
    '@/lib/work-routing-policy': policy, '@/lib/staff-auth': { getStaffSession: async () => staff, staffHome: (_role, access) => access === 'all' ? '/admin/workspace' : '/staff/sales' },
    'next/navigation': { redirect(url) { throw Error(`redirect:${url}`) }, notFound() { throw Error('not-found') } }, 'react/jsx-runtime': { jsx, jsxs: jsx },
  })
  await assert.rejects(page.default({ searchParams: Promise.resolve({ chatId: 'bad-id' }) }), /redirect:\/staff\/login/)
  staff = { id: 'support-one', role: 'support_team', accessLevel: 'all', name: 'Support', email: 'staff@example.test' }
  await assert.rejects(page.default({ searchParams: Promise.resolve({ chatId }) }), /redirect:\/admin\/workspace/)
  staff.accessLevel = 'limited'
  await assert.rejects(page.default({ searchParams: Promise.resolve({ chatId: ['bad-id', chatId] }) }), /not-found/)
  const tree = await page.default({ searchParams: Promise.resolve({ chatId }) })
  assert.deepEqual(nodes(tree, 'AssignedChats')[0].props, { staffId: 'support-one', selectedChatId: chatId })
})

test('admin inbox accepts canonical assignment links and preserves old conversation bookmarks', () => {
  for (const query of [new URLSearchParams({ conversationId: chatId }), new URLSearchParams({ c: chatId })]) {
    let selection
    const module = compile('components/admin/chat-inbox.tsx', {
      react: { useState: initial => [initial, () => undefined], useRef: () => ({ current: null }), useEffect() {} },
      'next/navigation': { useRouter: () => ({ replace: url => { selection = url } }), useSearchParams: () => query },
      swr: { __esModule: true, default: () => ({ data: { conversations: [{ ...chat, unreadForAdmin: true, lastMessage: message.body }] }, mutate() {} }) },
      'lucide-react': { Send: 'Send' }, '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') }, 'react/jsx-runtime': { jsx, jsxs: jsx },
    })
    const tree = module.ChatInbox()
    const thread = nodes(tree, 'div').flatMap(node => Array.isArray(node.props.children) ? node.props.children : []).find(node => typeof node?.type === 'function')
    assert.equal(thread?.props.id, chatId)
    nodes(tree, 'button').find(node => text(node).includes('Assigned customer')).props.onClick()
    assert.equal(selection, `/admin/chats?conversationId=${chatId}`)
  }
})
