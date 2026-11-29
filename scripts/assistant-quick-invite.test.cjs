const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })
function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const resolve = name => name in dependencies ? dependencies[name] : name === '@/lib/staff-access' ? load('lib/staff-access.ts') : name === '@/lib/staff-provisioning-policy' ? load('lib/staff-provisioning-policy.ts') : name === '@/components/admin/team-user-form' ? load('components/admin/team-user-form.ts') : require(name)
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(resolve, module, module.exports, ...Object.values(globals))
  return module.exports
}
function elements(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(child => elements(child, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...elements(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  if (typeof tree.type === 'function' && tree.type.name === 'StaffProvisioningCard') return text(tree.type(tree.props))
  return text(tree.props?.children)
}
const REQUEST_ID = '11111111-1111-4111-8111-111111111111'
const INVITE_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_REQUEST_ID = '33333333-3333-4333-8333-333333333333'
const TIME = '2026-11-28T12:00:00.000Z'
function receipt(overrides = {}) {
  return {
    type: 'staff-provisioning', success: true, requestId: REQUEST_ID, invitationRequestId: INVITE_ID,
    duplicate: false, profileCreated: true, nameProvisional: true, provisioningStatus: 'pending', sourceUrl: '/admin/team',
    message: 'The staff profile was created. Invitation setup is pending.',
    staff: { id: 'staff-synthetic', name: 'New Teammate', email: 'new@example.test', role: 'sales_agent', accessLevel: 'limited', status: 'active', phone: null, department: null, title: null, notes: null, createdAt: TIME, updatedAt: TIME },
    invitation: { status: 'pending', deliveryState: 'accepted', requestId: INVITE_ID, createdAt: TIME, expiresAt: '2026-12-01T12:00:00.000Z', acceptedAt: null, message: 'The email provider accepted this invitation; inbox delivery is not confirmed.' },
    ...overrides,
  }
}
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

function fixture(handler) {
  const requests = [], slots = []
  let cursor = 0, idCount = 0
  const fetcher = async (url, options = {}) => {
    const request = { url, ...options, payload: options.body ? JSON.parse(options.body) : null }
    requests.push(request)
    return handler(request, requests)
  }
  const helper = load('components/admin/assistant-quick-invite-client.ts', {}, { fetch: fetcher })
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useId() { const i = cursor++; slots[i] ??= `field-${i}`; return slots[i] },
  }
  const components = load('components/admin/assistant-quick-invite.tsx', {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/link': { __esModule: true, default: 'Link' }, 'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
    '@/components/admin/assistant-quick-invite-client': helper,
  }, { crypto: { randomUUID: () => ++idCount === 1 ? REQUEST_ID : OTHER_REQUEST_ID } })
  const render = (disabled = false) => { cursor = 0; return components.AssistantQuickInvite({ disabled }) }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  const field = name => [...elements(render(), 'input'), ...elements(render(), 'select')].find(node => node.props.name === name)
  return {
    helper, requests, render, field, components,
    change(name, value) { field(name).props.onChange({ target: { value } }) },
    async submit(disabled = false) { await elements(render(disabled), 'form')[0].props.onSubmit({ preventDefault() {} }); await flush() },
    async click(label) {
      const tree = render()
      let button = elements(tree, 'button').find(node => text(node).trim() === label)
      if (!button) {
        const card = elements(tree, components.StaffProvisioningCard)[0]
        if (card) button = elements(components.StaffProvisioningCard(card.props), 'button').find(node => text(node).trim() === label)
      }
      assert.ok(button, `button ${label}`)
      button.props.onClick()
      await flush()
    },
  }
}

test('email-only creation is explicit, defaults to Sales and fixed Limited, and omits name/password/access grants', async () => {
  const ui = fixture(() => response(receipt()))
  const initial = ui.render()
  assert.equal(ui.field('role').props.value, 'sales_agent')
  assert.deepEqual(elements(initial, 'input').map(node => node.props.name), ['email'])
  assert.equal(elements(initial, 'input').filter(node => ['password', 'checkbox', 'radio'].includes(node.props.type)).length, 0)
  ui.change('email', ' NEW@EXAMPLE.TEST ')
  assert.equal(ui.requests.length, 0)
  await ui.submit()
  assert.deepEqual(ui.requests[0].payload, { intent: 'create_limited_staff_and_invite', requestId: REQUEST_ID, email: 'new@example.test', role: 'sales_agent' })
  assert.equal(ui.requests[0].url, '/api/admin/staff/provision')
  assert.equal(ui.requests[0].credentials, 'include')
  assert.equal(ui.requests[0].cache, 'no-store')
  assert.equal(ui.field('email').props.disabled, true)
  assert.match(text(ui.render()), /Staff profile recorded/)
  assert.match(text(ui.render()), /Pending/)
  assert.match(text(ui.render()), /Inbox delivery and the teammate’s password setup are not yet confirmed/)
  assert.doesNotMatch(text(ui.render()), /Own-login setup accepted/)
})

test('department selection changes only the chosen limited role and invalid input never sends', async () => {
  const base = receipt()
  const ui = fixture(request => response(receipt({ requestId: request.payload.requestId, staff: { ...base.staff, role: 'support_team' } })))
  ui.change('role', 'support_team'); ui.change('email', 'bad-address')
  await ui.submit()
  assert.equal(ui.requests.length, 0)
  assert.match(text(ui.render()), /Enter the teammate’s work email/)
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.equal(ui.requests[0].payload.role, 'support_team')
  assert.equal(ui.requests[0].payload.accessLevel, undefined)
  assert.equal(elements(ui.render(), ui.components.StaffProvisioningCard).length, 1)
  assert.match(text(ui.render()), /Support/)
})

test('lost POST responses preserve the identical body and UUID across explicit retry, without allowing input changes', async () => {
  let attempts = 0
  const ui = fixture(() => { if (++attempts === 1) throw Error('Connection interrupted'); return response(receipt({ duplicate: true })) })
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.match(text(ui.render()), /Outcome unconfirmed/)
  assert.equal(ui.field('email').props.disabled, true)
  ui.change('email', 'other@example.test'); ui.change('role', 'finance_team')
  assert.equal(ui.field('email').props.value, 'new@example.test')
  assert.equal(ui.field('role').props.value, 'sales_agent')
  assert.ok(elements(ui.render(), 'button').some(button => text(button).trim() === 'Retry same request'))
  await ui.submit()
  assert.deepEqual(ui.requests[1].payload, ui.requests[0].payload)
  assert.equal(ui.requests.length, 2)
})

test('checking an unknown request is read-only and a missing receipt never creates a fresh ID', async () => {
  const ui = fixture(request => request.method === 'GET' ? response({ error: 'Not found', code: 'PROVISIONING_NOT_FOUND' }, 404) : Promise.reject(Error('Uncertain')))
  ui.change('email', 'new@example.test'); await ui.submit(); await ui.click('Check this request')
  assert.equal(ui.requests[1].method, 'GET')
  assert.equal(ui.requests[1].url, `/api/admin/staff/provision/${REQUEST_ID}`)
  assert.equal(ui.requests[1].payload, null)
  assert.match(text(ui.render()), /No saved result is available for this request yet/)
  await ui.submit()
  assert.deepEqual(ui.requests[2].payload, ui.requests[0].payload)
})

test('a saved profile without an invitation resumes the exact original request instead of creating a second account', async () => {
  let attempts = 0
  const base = receipt()
  const ui = fixture(request => {
    if (request.method === 'GET') return response(receipt({ invitation: { ...base.invitation, status: 'not_invited', deliveryState: null, requestId: null, createdAt: null, expiresAt: null, message: 'No invitation has been attempted.' } }))
    if (++attempts === 1) throw Error('Result interrupted after profile commit')
    return response(receipt({ duplicate: true }))
  })
  ui.change('email', 'new@example.test'); await ui.submit(); await ui.click('Check this request')
  assert.match(text(ui.render()), /Not invited/)
  await ui.click('Continue invitation for this user')
  assert.equal(ui.requests.length, 3)
  assert.deepEqual(ui.requests[2].payload, ui.requests[0].payload)
  assert.match(text(ui.render()), /Pending/)
})

test('verified provider-send failure retains the created account, routes recovery to Users & access, and never auto-resends', async () => {
  const base = receipt()
  const ui = fixture(() => response(receipt({ provisioningStatus: 'failed', invitation: { ...base.invitation, status: 'failed', deliveryState: 'rejected', message: 'The provider rejected this invitation.' } })))
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.match(text(ui.render()), /Failed to send/)
  assert.match(text(ui.render()), /Review this existing account in Users & access/)
  assert.equal(elements(ui.render(), 'button').filter(button => button.props.type === 'submit').length, 0)
  assert.equal(ui.requests.length, 1)
  await ui.submit()
  assert.equal(ui.requests.length, 1)
  await ui.click('Create another user')
  assert.equal(ui.field('email').props.value, '')
  assert.equal(ui.field('role').props.value, 'sales_agent')
})

test('unknown delivery remains pending until a read reports actual password-setup acceptance', async () => {
  const base = receipt()
  const ui = fixture(request => response(request.method === 'GET'
    ? receipt({ provisioningStatus: 'accepted', invitation: { ...base.invitation, status: 'accepted', acceptedAt: TIME } })
    : receipt({ provisioningStatus: 'unknown', invitation: { ...base.invitation, deliveryState: 'unknown', message: 'Delivery status is unknown.' } })))
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.match(text(ui.render()), /Pending · send unconfirmed/)
  assert.equal(elements(ui.render(), 'button').filter(button => text(button).trim() === 'Create another user').length, 0)
  await ui.click('Check invitation status')
  assert.match(text(ui.render()), /Own-login setup accepted/)
  assert.match(text(ui.render()), /does not confirm a later sign-in/)
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
})

test('changed accounts return a blocked review showing their real current access, never a new All-access grant', async () => {
  const base = receipt()
  const ui = fixture(() => response(receipt({ provisioningStatus: 'blocked', staff: { ...base.staff, accessLevel: 'all', role: 'finance_team' }, message: 'This account changed after the saved request. Review its current grant before inviting.' })))
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.match(text(ui.render()), /Saved account needs review/)
  assert.match(text(ui.render()), /Needs review/)
  assert.match(text(ui.render()), /All access/)
  assert.equal(ui.requests[0].payload.role, 'sales_agent')
  assert.equal(ui.requests[0].payload.accessLevel, undefined)
})

test('conflicting existing-email errors stay errors and allow correction without a fake success card', async () => {
  const ui = fixture(() => response({ error: 'A staff account already uses this email. Review Users & access.', code: 'STAFF_EMAIL_EXISTS', sourceUrl: '/admin/team' }, 409))
  ui.change('email', 'new@example.test'); await ui.submit()
  assert.match(text(ui.render()), /already uses this email/)
  assert.equal(elements(ui.render(), ui.components.StaffProvisioningCard).length, 0)
  assert.equal(ui.field('email').props.disabled, false)
  ui.change('email', 'different@example.test')
  assert.equal(ui.field('email').props.value, 'different@example.test')
})

test('mismatched or incomplete receipts are uncertain, including accepted status without acceptance evidence', async () => {
  const base = receipt()
  for (const result of [receipt({ requestId: OTHER_REQUEST_ID }), receipt({ staff: { ...base.staff, email: 'wrong@example.test' } }), receipt({ staff: { ...base.staff, role: 'finance_team' } }), receipt({ provisioningStatus: 'accepted', invitation: { ...base.invitation, status: 'accepted', acceptedAt: null } }), { success: true, message: 'Created!' }]) {
    const ui = fixture(() => response(result))
    ui.change('email', 'new@example.test'); await ui.submit()
    assert.equal(elements(ui.render(), ui.components.StaffProvisioningCard).length, 0)
    assert.match(text(ui.render()), /Outcome unconfirmed/)
    assert.equal(ui.field('email').props.disabled, true)
  }
})

test('double submit and disabled admin panels cannot duplicate the account request', async () => {
  let complete
  const ui = fixture(() => new Promise(resolve => { complete = resolve }))
  ui.change('email', 'new@example.test')
  await ui.submit(true)
  assert.equal(ui.requests.length, 0)
  const first = ui.submit()
  await ui.submit()
  assert.equal(ui.requests.length, 1)
  assert.equal(ui.field('email').props.disabled, true)
  complete(response(receipt()))
  await first
  assert.equal(ui.requests.length, 1)
})

test('a direct admin create command remains exact in department workspaces while ordinary emails and staff prompts keep their scope', async () => {
  const policy = load('lib/staff-provisioning-policy.ts')
  for (const example of [
    { workspace: 'users', prompt: 'Create user new@example.test', exact: true },
    { workspace: 'sales', prompt: 'Invite support user new@example.test', exact: true },
    { workspace: 'users', prompt: 'Summarize the customer email from new@example.test', exact: false },
    { workspace: 'users', prompt: 'Create user new@example.test with all access', exact: false },
    { staffRole: 'sales_agent', prompt: 'Create user new@example.test', exact: false },
  ]) {
    const slots = [], sends = []; let cursor = 0
    const react = {
      useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
      useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
      useId() { const i = cursor++; slots[i] ??= `field-${i}`; return slots[i] },
    }
    const panel = load('components/admin/assistant-panel.tsx', {
      react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
      '@ai-sdk/react': { useChat: () => ({ messages: [], sendMessage: async value => sends.push(value), addToolApprovalResponse() {}, status: 'ready', error: undefined }) },
      ai: { lastAssistantMessageIsCompleteWithApprovalResponses() {} },
      'next/link': { __esModule: true, default: 'Link' }, 'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
      '@/lib/admin-workflows': { BUSINESS_WORKFLOWS: [] }, '@/lib/admin-command-policy': load('lib/admin-command-policy.ts'),
      '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') },
      '@/lib/ai/model-presets': load('lib/ai/model-presets.ts'), '@/lib/ai/assistant-transport': { createAssistantTransport: () => ({}) },
      '@/components/admin/assistant-quick-invite': { AssistantQuickInvite: 'AssistantQuickInvite', StaffProvisioningToolCard: 'StaffProvisioningToolCard' },
      '@/components/knowledge/knowledge-chat': { KnowledgeChatShortcuts: 'KnowledgeChatShortcuts', KnowledgeToolEvidence: 'KnowledgeToolEvidence' },
      '@/components/admin/assistant-quick-invite-client': { isStaffProvisioningResult: () => false },
      '@/lib/staff-provisioning-policy': policy,
    })
    const render = () => { cursor = 0; return panel.AssistantPanel({ initialWorkspace: example.workspace, staffRole: example.staffRole }) }
    elements(render(), 'textarea')[0].props.onChange({ target: { value: example.prompt } })
    elements(render(), 'form')[0].props.onSubmit({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(sends.length, 1)
    if (example.exact) assert.equal(sends[0].text, example.prompt)
    else assert.match(sends[0].text, /^Workspace: /)
  }
})
