const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })
const cookies = import('better-auth/cookies')
function text(node) {
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (node == null || typeof node === 'boolean') return ''
  return typeof node === 'object' ? text(node.props?.children) : String(node)
}
async function fixture(page, { cookie, verifiedSession = null, verifierError } = {}) {
  const requestHeaders = new Headers(cookie ? { cookie } : {})
  let imports = 0, verifications = 0
  const dependencies = {
    'better-auth/cookies': await cookies,
    'next/headers': { headers: async () => requestHeaders },
    'next/navigation': { redirect(path) { throw Object.assign(new Error('verified redirect'), { redirect: path }) } },
    '@/components/auth-form': { AuthForm: 'AuthForm' },
    'react/jsx-runtime': { jsx, jsxs: jsx },
  }
  const module = { exports: {} }
  const file = `app/${page}/page.tsx`
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name === '@/lib/auth') {
      imports++
      return { auth: { api: { async getSession(input) {
        verifications++
        assert.equal(input.headers, requestHeaders)
        if (verifierError) throw verifierError
        return verifiedSession
      } } } }
    }
    assert.ok(Object.hasOwn(dependencies, name), name)
    return dependencies[name]
  }, module, module.exports)
  return { render: params => module.exports.default({ searchParams: Promise.resolve(params || {}) }), imports: () => imports, verifications: () => verifications }
}

test('anonymous sign-in and invitation pages do not initialize authentication or query unavailable storage', async () => {
  for (const page of ['sign-in', 'sign-up']) {
    for (const cookie of [undefined, 'preferences=dark; unrelated_session=opaque']) {
      const ui = await fixture(page, { cookie, verifierError: new Error('database unavailable') })
      const result = await ui.render()
      assert.equal(ui.imports(), 0)
      assert.equal(ui.verifications(), 0)
      if (page === 'sign-in') assert.equal(result.props.mode, 'sign-in')
      else assert.match(text(result), /Invitation required/)
    }
  }
})

test('plain and secure BetterAuth session cookies still require full verification before redirecting', async () => {
  for (const page of ['sign-in', 'sign-up']) {
    for (const name of ['better-auth.session_token', '__Secure-better-auth.session_token']) {
      const ui = await fixture(page, { cookie: `${name}=opaque-signed-token`, verifiedSession: { user: { id: 'verified-user' } } })
      await assert.rejects(ui.render({ redirectTo: '/customer/dashboard?tab=orders' }), error => error.redirect === '/customer/dashboard?tab=orders')
      assert.equal(ui.imports(), 1)
      assert.equal(ui.verifications(), 1)
    }
  }
})

test('an unverified cookie cannot create a signed-in redirect or bypass the invitation requirement', async () => {
  for (const page of ['sign-in', 'sign-up']) {
    const ui = await fixture(page, { cookie: '__Secure-better-auth.session_token=forged-or-expired', verifiedSession: null })
    const result = await ui.render({ redirectTo: '/customer/dashboard' })
    assert.equal(ui.verifications(), 1)
    if (page === 'sign-in') assert.equal(result.props.mode, 'sign-in')
    else assert.match(text(result), /Invitation required/)
  }
})

test('a present cookie never suppresses verifier failures or turns an unavailable check into a valid session', async () => {
  for (const page of ['sign-in', 'sign-up']) {
    const failure = new Error('database verification unavailable')
    const ui = await fixture(page, { cookie: 'better-auth.session_token=opaque-token', verifierError: failure })
    await assert.rejects(ui.render(), error => error === failure)
    assert.equal(ui.verifications(), 1)
  }
})

test('verified session redirects preserve the existing safe defaults and reject external targets', async () => {
  for (const [page, fallback] of [['sign-in', '/customer/dashboard'], ['sign-up', '/']]) {
    for (const redirectTo of [undefined, '//external.example', 'https://external.example']) {
      const ui = await fixture(page, { cookie: 'better-auth.session_token=opaque-token', verifiedSession: { user: { id: 'verified-user' } } })
      await assert.rejects(ui.render({ redirectTo }), error => error.redirect === fallback)
      assert.equal(ui.verifications(), 1)
    }
  }
})

test('a valid invitation still reaches the signup form anonymously without consuming it or verifying a session', async () => {
  const ui = await fixture('sign-up', { verifierError: new Error('database unavailable') })
  const token = 'i'.repeat(43)
  const form = await ui.render({ invite: token, redirectTo: '/customer/dashboard' })
  assert.equal(form.type, 'AuthForm')
  assert.equal(form.props.mode, 'sign-up')
  assert.equal(form.props.inviteToken, token)
  assert.equal(ui.verifications(), 0)
  assert.equal(ui.imports(), 0)
})
