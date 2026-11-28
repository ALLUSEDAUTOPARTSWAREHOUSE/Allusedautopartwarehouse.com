const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const ts = require('typescript')

function load(file, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : name === '@/lib/email-sender' ? load('lib/email-sender.ts') : name === '@/lib/request-origin' ? load('lib/request-origin.ts') : require(name), module, module.exports)
  return module.exports
}
async function environment(values, run) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  try { return await run() } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } }
}
const configured = { ADMIN_RESET_SECRET: 'local-regression-reset-secret', RESEND_API_KEY: 'local-regression-no-network', ADMIN_RESET_FROM: undefined, EMAIL_FROM: 'AUAPW <accounts@example.test>', RESEND_EMAIL_DOMAIN: undefined }
const owner = 'owner@example.test'
const digest = code => createHash('sha256').update(`${owner}:${code}:${configured.ADMIN_RESET_SECRET}`).digest('hex')

// Transactional storage fixture models the per-account advisory lock and
// rollback. No provider or production database is contacted by these tests.
function resetFixture() {
  let state = { rows: [], password: null, version: 0 }, unlock, gate = Promise.resolve(), nextId = 1
  const calls = [], sends = []
  let rejectSave = false, delivery = { ok: true, providerId: 'fixture-email' }, afterSend
  const add = (values = {}) => { const row = { id: nextId++, email: owner, otp_hash: digest('123456'), attempts: 0, consumed_at: null, expires_at: Date.now() + 600000, created_at: new Date(Date.now() - 120000).toISOString(), ...values }; state.rows.push(row); return row }
  function execute(sql, args = [], client = false) {
    calls.push({ sql, args, client })
    if (sql.includes('CREATE TABLE')) return { rows: [] }
    if (sql.startsWith('SELECT created_at')) return { rows: state.rows.filter(row => row.email === args[0] && Date.now() - new Date(row.created_at).getTime() < 86400000).sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id-a.id).slice(0,10).map(row => ({ created_at: row.created_at })) }
    if (sql.startsWith('SELECT id,otp_hash,attempts')) {
      assert.match(sql, /FOR UPDATE$/)
      assert.match(sql, /consumed_at IS NULL AND expires_at > now\(\) AND attempts < \$2/)
      const row = state.rows.filter(row => row.email === args[0] && row.consumed_at === null && row.expires_at > Date.now() && row.attempts < args[1]).sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id-a.id)[0]
      return { rows: row ? [{ ...row }] : [] }
    }
    if (sql.includes('INSERT INTO public.admin_password_reset_otps')) return { rows: [{ id: add({ email: args[0], otp_hash: args[1], created_at: new Date().toISOString() }).id }] }
    if (sql.includes('SET attempts=attempts+1')) { state.rows.find(row => row.id === args[0]).attempts++; return { rows: [] } }
    if (sql.includes('SET consumed_at')) {
      const matches = sql.includes('WHERE email') ? state.rows.filter(row => row.email === args[0] && row.consumed_at === null) : state.rows.filter(row => row.id === args[0] && row.consumed_at === null)
      for (const row of matches) row.consumed_at = Date.now()
      return { rows: [], rowCount: matches.length }
    }
    assert.fail(`Unexpected query: ${sql}`)
  }
  const pool = {
    query: async (sql, args) => execute(sql, args),
    connect: async () => {
      let snapshot, held = false
      const client = {
        query: async (sql, args) => {
          if (sql === 'BEGIN') { calls.push({ sql, client: true }); return { rows: [] } }
          if (sql.includes('pg_advisory_xact_lock')) {
            assert.deepEqual(args, [`admin-password-reset:${owner}`])
            const previous = gate
            gate = new Promise(resolve => { unlock = resolve })
            const release = unlock
            await previous
            client.unlock = release; held = true; snapshot = structuredClone(state)
            calls.push({ sql, client: true }); return { rows: [] }
          }
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            calls.push({ sql, client: true })
            if (sql === 'ROLLBACK' && snapshot) state = snapshot
            if (held) { held = false; client.unlock() }
            return { rows: [] }
          }
          assert.equal(held, true, 'all reset mutations use the locked transaction')
          return execute(sql, args, true)
        },
        release: () => assert.equal(held, false),
      }
      return client
    },
  }
  const api = load('lib/admin-password-reset.ts', {
    'server-only': {}, '@/lib/db': { pool }, '@/lib/admin-auth': { isAllowedAdminEmail: email => email === owner },
    '@/emails/password-reset': { default: () => null },
    '@/lib/mailer': { sendReactEmail: async message => { sends.push(message); if (afterSend) await afterSend(); return delivery } },
    '@/lib/admin-passwords': { ensurePasswordTables: async () => {}, saveAdminPassword: async (password, client) => { assert.ok(client?.query); if (rejectSave) throw new Error('fixture write failed'); state.password = password; return ++state.version } },
  })
  return { api, add, calls, sends, get state() { return state }, set rejectSave(value) { rejectSave = value }, set delivery(value) { delivery = value }, set afterSend(value) { afterSend = value } }
}

test('account sender accepts shared configuration and rejects test or malformed senders', () => {
  const { accountEmailSender } = load('lib/email-sender.ts')
  for (const [env, expected] of [
    [{}, null], [{ EMAIL_FROM: 'AUAPW <accounts@example.test>' }, 'AUAPW <accounts@example.test>'],
    [{ RESEND_EMAIL_DOMAIN: 'mail.example.test' }, 'AUAPW Website <notifications@mail.example.test>'],
    [{ ADMIN_RESET_FROM: 'reset@example.test', EMAIL_FROM: 'accounts@example.test' }, 'reset@example.test'],
    [{ ADMIN_RESET_FROM: 'invalid', EMAIL_FROM: 'accounts@example.test' }, null],
    [{ EMAIL_FROM: 'AUAPW <onboarding@resend.dev>' }, null],
    [{ EMAIL_FROM: 'AUAPW\n<accounts@example.test>' }, null], [{ RESEND_EMAIL_DOMAIN: 'example.test/path' }, null],
  ]) assert.equal(accountEmailSender(env), expected)
})

test('valid reset consumes its code and changes the password/session version in one commit; retries cannot change it again', async () => environment(configured, async () => {
  const f = resetFixture(); f.add()
  const results = await Promise.all([f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'New-password-123'), f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'Other-password-123')])
  assert.deepEqual(results, [true, false]); assert.equal(f.state.version, 1); assert.equal(f.state.password, 'New-password-123'); assert.equal(f.state.rows[0].attempts, 1)
  assert.ok(f.state.rows[0].consumed_at)
}))

test('password storage failure rolls back consumption and attempts so the original valid code can be retried', async () => environment(configured, async () => {
  const f = resetFixture(); f.add(); f.rejectSave = true
  await assert.rejects(() => f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'New-password-123'), /fixture write failed/)
  assert.equal(f.state.rows[0].consumed_at, null); assert.equal(f.state.rows[0].attempts, 0); assert.equal(f.state.version, 0)
  assert.ok(f.calls.some(call => call.sql === 'ROLLBACK'))
  f.rejectSave = false
  assert.equal(await f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'New-password-123'), true)
}))

test('password persistence uses the supplied transaction client and returns its new session version', async () => {
  const calls = []
  const passwords = load('lib/admin-passwords.ts', { 'server-only': {}, '@/lib/db': { pool: { query: () => assert.fail('escaped the reset transaction') } } })
  const version = await passwords.saveAdminPassword('New-password-123', { query: async (sql, values) => { calls.push({ sql, values }); return { rows: [{ session_version: 4 }] } } })
  assert.equal(version, 4); assert.equal(calls.length, 1); assert.match(calls[0].sql, /session_version \+ 1/)
  assert.equal(await passwords.verifyPassword('New-password-123', calls[0].values[0]), true)
})

test('concurrent incorrect guesses cannot pass the five-attempt budget and an expired code cannot reset a password', async () => environment(configured, async () => {
  const f = resetFixture(); f.add({ attempts: 4 })
  assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => f.api.verifyAdminPasswordOtpAndReset(owner, '654321', 'New-password-123'))), Array(8).fill(false))
  assert.equal(f.state.rows[0].attempts, 5); assert.ok(f.state.rows[0].consumed_at); assert.equal(f.state.version, 0)
  assert.equal(await f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'New-password-123'), false)
  f.add({ expires_at: Date.now() - 1 })
  assert.equal(await f.api.verifyAdminPasswordOtpAndReset(owner, '123456', 'New-password-123'), false)
}))

test('simultaneous reset requests send one email, protect the current code, and suppress credential-bearing provider logs', async () => environment(configured, async () => {
  const f = resetFixture()
  await Promise.all(Array.from({ length: 4 }, () => f.api.requestAdminPasswordOtp(owner)))
  assert.equal(f.sends.length, 1); assert.equal(f.state.rows.length, 1); assert.equal(f.state.rows[0].consumed_at, null)
  assert.equal(f.sends[0].from, configured.EMAIL_FROM); assert.equal(f.sends[0].logErrors, false)
  assert.match(f.sends[0].idempotencyKey, /^admin-password-reset\/\d+$/)
  assert.match(f.sends[0].react.props.code, /^\d{6}$/)
}))

test('reset request daily quota and unknown accounts create no new code or email', async () => environment(configured, async () => {
  const f = resetFixture()
  for (let i = 0; i < 10; i++) f.add()
  await f.api.requestAdminPasswordOtp(owner)
  assert.equal(f.sends.length, 0); assert.equal(f.state.rows.length, 10)
  const callCount = f.calls.length
  await f.api.requestAdminPasswordOtp('unknown@example.test')
  assert.equal(f.calls.length, callCount)
}))

test('a failed old reset send revokes only its own code and leaves a newer request intact', async () => environment(configured, async () => {
  const f = resetFixture(); f.delivery = { ok: false, error: 'private-code-never-log' }
  f.afterSend = () => f.add({ created_at: new Date(Date.now() + 1).toISOString() })
  await assert.rejects(() => f.api.requestAdminPasswordOtp(owner), /Unable to send/)
  assert.ok(f.state.rows[0].consumed_at); assert.equal(f.state.rows[1].consumed_at, null)
  assert.equal(f.calls.at(-1).client, false); assert.match(f.calls.at(-1).sql, /WHERE id = \$1/)
}))

test('customer invitation accepts the shared sender and rejects missing/test configuration before storing a token', async () => environment({ ...configured, AUAPW_PUBLIC_URL: 'https://portal.example.test' }, async () => {
  let created = 0, sent = 0
  const post = load('app/api/admin/customer-invites/route.ts', {
    '@/lib/admin-auth': { getAdminSession: async () => ({ email: owner }) }, '@/emails/customer-invite': { default: () => null },
    '@/lib/customer-invites': { createCustomerInvite: async () => { created++; return 'local-token' }, revokeCustomerInvite: async () => {} },
    '@/lib/mailer': { sendReactEmail: async options => { sent++; assert.equal(options.from, configured.EMAIL_FROM); assert.equal(options.logErrors, false); return { ok: true } } },
  }).POST
  const request = () => new Request('https://portal.example.test/api/admin/customer-invites', { method: 'POST', headers: { origin: 'https://portal.example.test', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'customer@example.test' }) })
  assert.equal((await post(request())).status, 200); assert.equal(created, 1); assert.equal(sent, 1)
  await environment({ EMAIL_FROM: 'onboarding@resend.dev' }, async () => { assert.equal((await post(request())).status, 503) })
  assert.equal(created, 1); assert.equal(sent, 1)
}))

test('malformed invitation cookies return an ordinary forbidden signup instead of a server error', async () => {
  class APIError extends Error {}
  const api = load('lib/auth.ts', {
    'better-auth': { betterAuth: config => config }, 'better-auth/api': { APIError }, '@/lib/db': { pool: {} },
    '@/lib/customer-invites': { consumeCustomerInvite: async (_email, token) => { assert.equal(token, null); return false } },
  }).auth
  await assert.rejects(() => api.databaseHooks.user.create.before({ email: 'customer@example.test' }, { headers: new Headers({ cookie: 'auapw_invite=%E0%A4%A' }) }), APIError)
})
