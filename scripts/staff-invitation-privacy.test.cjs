const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
function load(file, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  new Function('require', 'module', 'exports', outputText)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const privacy = load('lib/public-site-privacy.ts')
const links = load('lib/staff-invitation-link.ts')

test('new fragment invitation secrets never become an HTTP query and both new and legacy addresses clean completely', () => {
  const token = 'valid-token-for-local-invitation-only-123'
  for (const separator of ['#', '?']) {
    const address = `https://portal.example.test/staff/accept-invite${separator}token=${token}&staff=staff_1&tracking=private`
    const result = links.readStaffInvitationLink(address)
    assert.deepEqual(result, { token, staffId: 'staff_1', cleanUrl: 'https://portal.example.test/staff/accept-invite' })
    assert.doesNotMatch(result.cleanUrl, /token|staff_1|tracking/)
    if (separator === '#') assert.equal(new URL(address).search, '')
  }
  assert.deepEqual(links.readStaffInvitationLink('https://portal.example.test/staff/accept-invite'), { token: '', staffId: '', cleanUrl: 'https://portal.example.test/staff/accept-invite' })
})

test('private admin/staff paths never mount public telemetry or customer scripts, including encoded paths and unknown hydration', () => {
  let pathname = '/staff/accept-invite'
  const jsx = (type, props) => ({ type, props })
  const ui = load('components/public-site-only.tsx', {
    react: { useEffect: () => {} }, 'next/navigation': { usePathname: () => pathname },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@vercel/analytics/next': { Analytics: 'Analytics' }, '@vercel/speed-insights/next': { SpeedInsights: 'SpeedInsights' },
    '@/lib/public-site-privacy': privacy,
  })
  for (const path of ['/admin', '/admin/team', '/staff', '/staff/login', '/staff/accept-invite?token=secret', '/%73taff/accept-invite', '/sign-up?invite=secret', '/sign-in', '/account/login?invite=secret', '/customer/dashboard', null]) {
    pathname = path
    assert.equal(privacy.isPrivatePortalPath(path), true)
    assert.equal(ui.PublicSiteOnly({ children: 'third-party-script' }), null)
    assert.equal(ui.PublicTelemetry(), null)
  }
  pathname = '/brands/ford/engine'
  assert.equal(ui.PublicSiteOnly({ children: 'public-widget' }), 'public-widget')
  const tree = ui.PublicTelemetry()
  assert.equal(tree.props.children[0].type, 'Analytics'); assert.equal(tree.props.children[1].type, 'SpeedInsights')
  for (const child of tree.props.children) {
    assert.equal(child.props.beforeSend({ type: 'pageview', url: 'https://portal.example.test/staff/accept-invite#token=private' }), null)
    const event = { type: 'pageview', url: 'https://portal.example.test/brands/ford' }
    assert.equal(child.props.beforeSend(event), event)
  }
})

test('invitation sender uses AUAPW setup/login links, bounded expiry and a provider idempotency key without logging secret error text', async () => {
  const sent = []
  const outcome = { ok: true, deliveryState: 'accepted', providerId: 'provider-1' }
  const api = load('lib/staff-invites.ts', {
    'server-only': {}, '@/lib/db': { pool: {} }, '@/emails/staff-invite': { default: () => null },
    '@/lib/mailer': { emailFromAddress: () => 'AUAPW <team@example.test>', sendReactEmail: async input => { sent.push(input); return outcome } },
    '@/lib/email-sender': { accountEmailSender: () => 'AUAPW <team@example.test>' },
  })
  const inviteUrl = 'https://portal.example.test/staff/accept-invite#token=local-test-token&staff=staff_1'
  const requestId = '11111111-1111-4111-8111-111111111111'
  assert.equal(await api.sendStaffInviteEmail({ email: 'recipient@example.test', name: 'Sample', inviteUrl, requestId }), outcome)
  assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ['recipient@example.test'])
  assert.equal(sent[0].idempotencyKey, `staff-invitation/${requestId}`)
  assert.equal(sent[0].logErrors, false)
  assert.equal(sent[0].react.props.inviteUrl, inviteUrl); assert.equal(sent[0].react.props.loginUrl, 'https://portal.example.test/staff/login')
  assert.equal(sent[0].react.props.expiresHours, 72); assert.match(sent[0].subject, /AUAPW/)
})

test('mailer accepts the idempotency key and suppresses raw provider errors for credential setup mail', async () => {
  const previousKey = process.env.RESEND_API_KEY
  process.env.RESEND_API_KEY = 'test-only-no-network'
  const calls = [], logs = [], originalError = console.error
  console.error = (...values) => logs.push(values)
  try {
    const api = load('lib/mailer.ts', { 'server-only': {}, 'react-email': { render: async () => 'mocked template' }, resend: { Resend: class { constructor() { this.emails = { send: async (body, options) => { calls.push({ body, options }); return { error: { message: 'private-token-should-never-log', statusCode: 500 }, data: null } } } } } } })
    const result = await api.sendReactEmail({ to: 'recipient@example.test', subject: 'Setup', react: {}, idempotencyKey: 'staff-invitation/test', logErrors: false })
    assert.equal(result.deliveryState, 'unknown'); assert.equal(result.ok, false)
    assert.deepEqual(calls[0].options, { idempotencyKey: 'staff-invitation/test' }); assert.equal(logs.length, 0)
  } finally { console.error = originalError; if (previousKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previousKey }
})
