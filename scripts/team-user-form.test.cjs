const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const root = resolve(__dirname, '..')
const jsx = (type, props) => ({ type, props: props || {} })
function evaluate(path, modules = {}, globals = {}) {
  const code = ts.transpileModule(readFileSync(resolve(root, path), 'utf8'), {
    fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const module = { exports: {} }
  const requireStub = name => {
    if (name === '@/lib/staff-access') return evaluate('lib/staff-access.ts', { zod: require('zod') })
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' }
    if (Object.hasOwn(modules, name)) return modules[name]
    throw new Error(`Unexpected import: ${name}`)
  }
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(requireStub, module, module.exports, ...Object.values(globals))
  return module.exports
}
function elements(node, type) {
  if (Array.isArray(node)) return node.flatMap(child => elements(child, type))
  if (!node || typeof node !== 'object') return []
  return [...(node.type === type ? [node] : []), ...elements(node.props?.children, type)]
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node !== 'object') return String(node)
  return text(node.props?.children)
}
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })
const alice = {
  id: 'staff-alice', name: 'Alice', email: 'alice@example.test', phone: null,
  role: 'sales_agent', accessLevel: 'limited', department: null, title: null, notes: null, status: 'active',
  createdAt: '2026-11-28T12:00:00.000Z', updatedAt: '2026-11-28T12:00:00.000Z',
}

function uiHarness(handler) {
  const requests = []
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }
    requests.push(request)
    return handler(request, requests)
  }
  const helper = evaluate('components/admin/team-user-form.ts', {}, { fetch })
  const hooks = []
  const effects = []
  let cursor = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useId() { const index = cursor++; hooks[index] ??= `field-${index}`; return hooks[index] },
    useState(initial) { const index = cursor++; if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial; return [hooks[index], next => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next }] },
    useRef(initial) { const index = cursor++; hooks[index] ??= { current: initial }; return hooks[index] },
    useCallback(fn, deps) { const index = cursor++; if (!same(hooks[index]?.deps, deps)) hooks[index] = { deps, fn }; return hooks[index].fn },
    useEffect(fn, deps) { const index = cursor++; if (!same(hooks[index]?.deps, deps)) { hooks[index] = { deps }; effects.push(fn) } },
  }
  const router = { push: () => {} }
  const names = ['Button', 'Input', 'Textarea', 'Badge', 'Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription', 'DialogFooter']
  const modules = {
    react,
    'next/navigation': { useRouter: () => router },
    'lucide-react': Object.fromEntries(['Users', 'Headset', 'Code2', 'ShoppingCart', 'Receipt', 'Plus', 'Pencil', 'Trash2', 'Mail', 'Phone', 'Loader2', 'ShieldCheck', 'LockKeyhole'].map(name => [name, name])),
    '@/components/admin/team-user-form': helper,
  }
  for (const path of ['button', 'input', 'textarea', 'badge', 'dialog']) modules[`@/components/ui/${path}`] = Object.fromEntries(names.map(name => [name, name]))
  const module = evaluate('components/admin/team-directory-client.tsx', modules, { confirm: () => true })
  const render = () => { cursor = 0; return module.TeamDirectoryClient() }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    helper, requests, render, flush,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    openCreate() { elements(render(), 'Button').find(node => typeof node.props.onClick === 'function' && text(node).includes('Create user')).props.onClick() },
    openEdit() { elements(render(), 'Button').find(node => node.props['aria-label'] === 'Edit Alice').props.onClick() },
    change(name, value) {
      const tree = render()
      const node = [...elements(tree, 'Input'), ...elements(tree, 'Textarea'), ...elements(tree, 'select')].find(node => node.props.name === name)
      assert.ok(node, `field ${name}`)
      node.props.onChange({ target: { value } })
    },
    chooseAll() { elements(render(), 'input').find(node => node.props.type === 'radio' && node.props.value === 'all').props.onChange() },
    confirmAll() { elements(render(), 'input').find(node => node.props.name === 'confirmAllAccess').props.onChange({ target: { checked: true } }) },
    async submit() { await elements(render(), 'form')[0].props.onSubmit({ preventDefault() {} }); await flush() },
    async action(label) { [...elements(render(), 'Button'), ...elements(render(), 'button')].find(node => node.props['aria-label'] === label).props.onClick(); await flush() },
  }
}

test('new users default to Limited and grants of All require explicit confirmation independent of role', async () => {
  const ui = uiHarness(request => request.method === 'POST' ? response({ success: true, staff: { ...alice, accessLevel: request.payload.accessLevel } }, 201) : response({ staff: [] }))
  await ui.load(); ui.openCreate()
  assert.equal(elements(ui.render(), 'input').find(node => node.props.value === 'limited').props.checked, true)
  ui.change('name', 'Alice'); ui.change('email', 'Alice@example.test'); ui.change('role', 'developer_team'); ui.chooseAll()
  await ui.submit()
  assert.equal(ui.requests.length, 1, 'unconfirmed All must not reach a mutation endpoint')
  assert.match(text(ui.render()), /Confirm that this user should receive full admin/)
  ui.confirmAll(); ui.change('loginMode', 'none'); await ui.submit()
  const posted = ui.requests.find(request => request.method === 'POST')
  assert.equal(posted.payload.accessLevel, 'all')
  assert.equal(posted.payload.role, 'developer_team')
  assert.equal(posted.payload.confirmAllAccess, true)
  assert.equal(posted.payload.email, 'alice@example.test')
  assert.equal(ui.requests.filter(request => request.url.includes('/invite')).length, 0)
})

test('password failure after profile creation retries credentials for the same ID without another profile save', async () => {
  let credentials = 0
  const ui = uiHarness(request => {
    if (request.url.endsWith('/credentials')) return ++credentials === 1 ? response({ error: 'Password service unavailable' }, 503) : response({ success: true })
    if (request.method === 'POST') return response({ success: true, staff: alice }, 201)
    return response({ staff: [] })
  })
  await ui.load(); ui.openCreate(); ui.change('name', 'Alice'); ui.change('email', alice.email); ui.change('loginMode', 'password'); ui.change('password', 'test-password-123')
  await ui.submit()
  assert.equal(elements(ui.render(), 'Dialog')[0].props.open, true)
  assert.match(text(ui.render()), /profile is saved for Alice, but password setup was not confirmed/)
  assert.ok(elements(ui.render(), 'Button').some(node => text(node) === 'Retry password setup'))
  await ui.submit()
  assert.deepEqual(ui.requests.filter(request => request.method).map(request => [request.method, request.url]), [
    ['POST', '/api/admin/staff'], ['PUT', '/api/admin/staff/staff-alice/credentials'], ['PUT', '/api/admin/staff/staff-alice/credentials'],
  ])
  assert.equal(elements(ui.render(), 'Dialog')[0].props.open, false)
  assert.match(text(ui.render()), /password setup confirmed/)
})

test('limited-to-all edit carries confirmation and optimistic version; an existing all-access edit does not grant implicitly', async () => {
  let saved = alice
  const ui = uiHarness(request => {
    if (request.method === 'PATCH') {
      saved = { ...alice, accessLevel: 'all', updatedAt: '2026-11-28T13:00:00.000Z' }
      return response({ success: true, staff: saved })
    }
    return response({ staff: [saved] })
  })
  await ui.load(); ui.openEdit(); ui.chooseAll(); ui.confirmAll(); await ui.submit()
  const patch = ui.requests.find(request => request.method === 'PATCH')
  assert.equal(patch.payload.expectedUpdatedAt, alice.updatedAt)
  assert.equal(patch.payload.confirmAllAccess, true)
  assert.equal(patch.payload.accessLevel, 'all')
  ui.openEdit()
  assert.equal(elements(ui.render(), 'input').filter(node => node.props.name === 'confirmAllAccess').length, 0)
})

test('a failed directory request is an error, never a successful empty directory', async () => {
  const ui = uiHarness(() => response({ error: 'Access denied' }, 403))
  await ui.load()
  assert.match(text(ui.render()), /Access denied/)
  assert.doesNotMatch(text(ui.render()), /No users have been created/)
  assert.equal(elements(ui.render(), 'Button').find(node => text(node).includes('Create user')).props.disabled, true)
  assert.ok(elements(ui.render(), 'div').some(node => node.props.role === 'alert'))
})

test('rejected delete and activation requests preserve the user and show server errors, with version guards', async () => {
  const ui = uiHarness(request => request.method
    ? response({ error: request.method === 'DELETE' ? 'User changed; refresh first' : 'Status update rejected' }, 409)
    : response({ staff: [alice] }))
  await ui.load(); await ui.action('Remove Alice')
  assert.equal(elements(ui.render(), 'article').length, 1)
  assert.match(text(ui.render()), /User changed; refresh first/)
  assert.equal(ui.requests[1].payload.expectedUpdatedAt, alice.updatedAt)
  await ui.action('Review status for Alice'); await ui.action('Deactivate Alice')
  assert.equal(elements(ui.render(), 'article').length, 1)
  assert.match(text(ui.render()), /Status update rejected/)
  assert.equal(ui.requests[2].payload.status, 'inactive')
  assert.equal(ui.requests[2].payload.expectedUpdatedAt, alice.updatedAt)
  assert.equal(elements(ui.render(), 'p').filter(node => node.props.role === 'status').length, 0)
})

test('uncertain profile creation blocks a repeated create until the directory is checked', async () => {
  const ui = uiHarness(request => { if (request.method === 'POST') throw new TypeError('response lost'); return response({ staff: [] }) })
  await ui.load(); ui.openCreate(); ui.change('name', 'Alice'); ui.change('email', alice.email)
  await ui.submit(); await ui.submit()
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
  assert.ok(elements(ui.render(), 'Button').some(node => text(node) === 'Close & check directory'))
})

test('incomplete access metadata fails closed instead of labelling an unknown user Limited', async () => {
  const { accessLevel, ...withoutAccess } = alice
  const ui = uiHarness(() => response({ staff: [withoutAccess] }))
  await ui.load()
  assert.equal(elements(ui.render(), 'article').length, 0)
  assert.match(text(ui.render()), /Access levels could not be verified/)
})

const invitation = (overrides = {}) => ({ status: 'pending', deliveryState: 'accepted', requestId: '11111111-1111-4111-8111-111111111111', createdAt: '2026-11-28T12:00:00Z', expiresAt: '2026-12-01T12:00:00Z', acceptedAt: null, message: 'Accepted by the email provider; awaiting password setup. Inbox delivery is not confirmed.', ...overrides })

test('create user defaults to a secure invitation after the acknowledged profile and retains the selected department/access', async () => {
  const user = { ...alice, role: 'buying_team' }
  const ui = uiHarness(request => {
    if (request.url.endsWith('/invite')) return response({ success: true, staffId: user.id, requestId: request.payload.requestId, invitation: invitation({ requestId: request.payload.requestId }) })
    if (request.method === 'POST') return response({ success: true, staff: user }, 201)
    return response({ staff: [] })
  })
  await ui.load(); ui.openCreate()
  assert.equal(elements(ui.render(), 'select').find(node => node.props.name === 'loginMode').props.value, 'invite')
  ui.change('name', 'Alice'); ui.change('email', alice.email); ui.change('role', 'buying_team'); await ui.submit()
  const writes = ui.requests.filter(request => request.method)
  assert.equal(writes.length, 2); assert.equal(writes[0].url, '/api/admin/staff'); assert.equal(writes[1].url, '/api/admin/staff/staff-alice/invite')
  assert.equal(writes[0].payload.role, 'buying_team'); assert.equal(writes[0].payload.accessLevel, 'limited')
  assert.equal(writes[1].payload.expectedUpdatedAt, alice.updatedAt); assert.match(writes[1].payload.requestId, /^[0-9a-f-]{36}$/)
  assert.equal(elements(ui.render(), 'Dialog')[0].props.open, false)
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Pending'))
  assert.equal(elements(ui.render(), 'Badge').some(node => text(node) === 'Accepted'), false)
  assert.match(text(ui.render()), /Inbox delivery is not confirmed/)
  assert.match(text(ui.render()), /Buying Team/)
})

test('uncertain invitation after create retries the same request and saved user without duplicate creation or new token intent', async () => {
  let attempts = 0
  const ui = uiHarness(request => {
    if (request.url.endsWith('/invite')) {
      if (++attempts === 1) throw TypeError('response lost after provider call')
      return response({ success: true, staffId: alice.id, requestId: request.payload.requestId, invitation: invitation({ requestId: request.payload.requestId, deliveryState: 'unknown', message: 'Email acceptance is unknown. No automatic resend.' }) })
    }
    if (request.method === 'POST') return response({ success: true, staff: alice }, 201)
    return response({ staff: [] })
  })
  await ui.load(); ui.openCreate(); ui.change('name', 'Alice'); ui.change('email', alice.email); await ui.submit()
  assert.equal(elements(ui.render(), 'Dialog')[0].props.open, true)
  assert.match(text(ui.render()), /profile is saved for Alice, but invitation setup was not confirmed/)
  await ui.submit()
  const attemptsData = ui.requests.filter(request => request.url.endsWith('/invite'))
  assert.equal(attemptsData.length, 2); assert.deepEqual(attemptsData[0].payload, attemptsData[1].payload)
  assert.equal(ui.requests.filter(request => request.url === '/api/admin/staff' && request.method === 'POST').length, 1)
  assert.match(text(ui.render()), /acceptance is unknown/)
})

test('directory displays pending, accepted setup and failed provider states and refresh does not send email', async () => {
  const ui = uiHarness(request => request.url.endsWith('/invite')
    ? response({ success: true, staffId: alice.id, invitation: invitation({ status: 'accepted', acceptedAt: '2026-11-28T13:00:00Z', message: 'The user completed password setup.' }) })
    : response({ staff: [{ ...alice, role: 'finance_team', invitation: invitation() }, { ...alice, id: 'failed', name: 'Failed User', invitation: invitation({ status: 'failed', deliveryState: 'rejected', message: 'Provider rejected email.' }) }] }))
  await ui.load()
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Pending'))
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Failed to send'))
  await ui.action('Refresh invitation for Alice')
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Accepted'))
  assert.match(text(ui.render()), /Setup completed/)
  assert.equal(ui.requests.some(request => request.method === 'POST'), false)
  assert.match(text(ui.render()), /Finance Team/)
})

test('profile security edits refresh revoked invitation status and clear a stale global action error', async () => {
  let saved = false
  const ui = uiHarness(request => {
    if (request.method === 'PATCH' && request.payload.status) return response({ error: 'Previous status action rejected' }, 409)
    if (request.method === 'PATCH') {
      saved = true
      // Profile mutation responses may omit invitation metadata. The directory
      // refresh must replace the old summary after the server revokes its link.
      return response({ success: true, staff: { ...alice, role: 'finance_team', updatedAt: '2026-11-28T14:00:00.000Z' } })
    }
    return response({ staff: [{ ...alice, role: saved ? 'finance_team' : 'sales_agent', invitation: saved
      ? invitation({ status: 'revoked', message: 'This setup link was revoked after the role changed.' })
      : invitation() }] })
  })
  await ui.load(); await ui.action('Review status for Alice'); await ui.action('Deactivate Alice')
  assert.match(text(ui.render()), /Previous status action rejected/)
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Pending'))
  ui.openEdit(); ui.change('role', 'finance_team'); await ui.submit()
  assert.equal(ui.requests.filter(request => request.url === '/api/admin/staff' && !request.method).length, 2)
  assert.ok(elements(ui.render(), 'Badge').some(node => text(node) === 'Revoked'))
  assert.equal(elements(ui.render(), 'Badge').some(node => text(node) === 'Pending'), false)
  assert.doesNotMatch(text(ui.render()), /Previous status action rejected/)
  assert.equal(ui.requests.some(request => request.url.includes('/invite')), false)
})

test('every displayed user field opens its exact review or edit control without sending a mutation', async () => {
  const ui = uiHarness(() => response({ staff: [{ ...alice, invitation: invitation() }] }))
  await ui.load()
  const fields = [
    ['Edit name for Alice', 'name'], ['Edit email for Alice', 'email'], ['Edit phone for Alice', 'phone'],
    ['Edit title for Alice', 'title'], ['Edit department role for Alice', 'role'], ['Edit department name for Alice', 'department'],
    ['Edit internal notes for Alice', 'notes'], ['Edit access for Alice', 'access'], ['Review permissions for Alice', 'access'],
    ['Review invitation for Alice', 'invitation'], ['Review status for Alice', 'status'],
    ['Review user id for Alice', 'audit'], ['Review created for Alice', 'audit'], ['Review updated for Alice', 'audit'],
  ]
  for (const [label, focus] of fields) {
    const control = elements(ui.render(), 'button').find(node => node.props['aria-label'] === label)
    assert.ok(control, label); assert.equal(control.props.type, 'button'); assert.match(control.props.className, /focus-visible/)
    await ui.action(label)
    assert.equal(elements(ui.render(), 'Dialog')[0].props.open, true)
    const content = elements(ui.render(), 'DialogContent')[0]
    let selected, focused = false, prevented = false
    content.props.ref.current = { querySelector(selector) { selected = selector; return { focus() { focused = true } } } }
    content.props.onOpenAutoFocus({ preventDefault() { prevented = true } })
    assert.equal(selected, `[data-user-field="${focus}"]`); assert.equal(focused, true); assert.equal(prevented, true)
    elements(ui.render(), 'Button').find(node => text(node) === 'Cancel').props.onClick()
  }
  assert.equal(ui.requests.filter(request => request.method).length, 0)
})

test('cancel discards unsaved user details and opening invitation or audit fields never grants access or sends mail', async () => {
  const ui = uiHarness(() => response({ staff: [{ ...alice, invitation: invitation() }] }))
  await ui.load(); await ui.action('Edit email for Alice'); ui.change('email', 'unsaved@example.test'); ui.chooseAll()
  elements(ui.render(), 'Button').find(node => text(node) === 'Cancel').props.onClick()
  await ui.action('Edit email for Alice')
  assert.equal(elements(ui.render(), 'Input').find(node => node.props.name === 'email').props.value, alice.email)
  assert.equal(elements(ui.render(), 'input').find(node => node.props.value === 'limited').props.checked, true)
  elements(ui.render(), 'Button').find(node => text(node) === 'Cancel').props.onClick()
  await ui.action('Review invitation for Alice')
  assert.match(text(ui.render()), /opening this section does not send an email/)
  elements(ui.render(), 'Button').find(node => text(node) === 'Cancel').props.onClick()
  await ui.action('Review user id for Alice')
  assert.match(text(ui.render()), /cannot be edited as profile values/)
  assert.equal(elements(ui.render(), 'Input').some(node => ['id', 'createdAt', 'updatedAt'].includes(node.props.name)), false)
  assert.equal(ui.requests.filter(request => request.method).length, 0)
})

test('department tabs filter the actual user cards and preserve the new-user role default', async () => {
  const users = [alice, { ...alice, id: 'staff-buyer', name: 'Buyer', email: 'buyer@example.test', role: 'buying_team' }]
  const ui = uiHarness(() => response({ staff: users })); await ui.load()
  const tab = elements(ui.render(), 'button').find(node => node.props['aria-pressed'] !== undefined && text(node).includes('Buying Team'))
  tab.props.onClick()
  assert.equal(elements(ui.render(), 'article').length, 1); assert.match(text(elements(ui.render(), 'article')[0]), /Buyer/)
  ui.openCreate(); assert.equal(elements(ui.render(), 'select').find(node => node.props.name === 'role').props.value, 'buying_team')
  assert.equal(ui.requests.filter(request => request.method).length, 0)
})
