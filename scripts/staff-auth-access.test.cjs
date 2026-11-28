const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createHmac, createHash, scryptSync } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { NextRequest } = require('next/server')
const ts = require('typescript')

function load(file, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'module', 'exports', outputText)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name === '@/lib/email-sender' ? load('lib/email-sender.ts') : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const previousEnv = Object.fromEntries(['ADMIN_SESSION_SECRET', 'BETTER_AUTH_SECRET', 'ADMIN_PASSWORD', 'ADMIN_EMAIL'].map(key => [key, process.env[key]]))
process.env.ADMIN_SESSION_SECRET = 'local-auth-regression-secret'
delete process.env.BETTER_AUTH_SECRET
process.env.ADMIN_PASSWORD = 'Owner-test-password-123'
process.env.ADMIN_EMAIL = 'owner@example.test'
after(() => { for (const [key, value] of Object.entries(previousEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } })

const secret = process.env.ADMIN_SESSION_SECRET
const staff = { id: 'person_1', email: 'person@example.test', name: 'Current Person', role: 'sales_agent' }
const staffPassword = 'Staff-test-password-123'
const salt = 'a'.repeat(32)
const staffHash = `scrypt:${salt}:${scryptSync(staffPassword, salt, 64).toString('hex')}`
const request = (path, body, origin = 'https://store.example') => new NextRequest(`https://store.example${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const access = load('lib/staff-access.ts')
const cookieOptions = load('lib/session-cookie.ts')

function fixture({ accessLevel = 'limited', oldSchema = false } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,email TEXT,name TEXT,role TEXT,status TEXT${oldSchema ? '' : ',access_level TEXT'});
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,password_hash TEXT,session_version INTEGER,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE staff_invites(id INTEGER PRIMARY KEY,staff_id TEXT,token_hash TEXT,expires_at TEXT,consumed_at TEXT,accepted_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE staff_access_events(id TEXT PRIMARY KEY,actor_id TEXT,actor_email TEXT,actor_name TEXT,actor_source TEXT,staff_id TEXT,action TEXT,previous_state TEXT,next_state TEXT,changed_fields TEXT,command_id TEXT);`)
  db.prepare(`INSERT INTO staff_members VALUES(?,?,?,?,?${oldSchema ? '' : ',?'})`).run(staff.id, staff.email, staff.name, staff.role, 'active', ...(oldSchema ? [] : [accessLevel]))
  db.prepare('INSERT INTO staff_credentials(staff_id,password_hash,session_version) VALUES(?,?,?)').run(staff.id, staffHash, 0)
  const jar = new Map(), queries = [], releases = []
  let ownerVersion = 0, failCredentialSave = false, failAuditSave = false, lock = Promise.resolve()
  async function query(sql, args = [], source = 'pool') {
    queries.push({ sql, source })
    if (/CREATE (TABLE|INDEX)/.test(sql)) return { rows: [] }
    if (failCredentialSave && /INSERT INTO staff_credentials/.test(sql)) throw Error('simulated private provider failure')
    if (failAuditSave && /INSERT INTO public.staff_access_events/.test(sql)) throw Error('simulated missing audit migration')
    const binds = []
    // Translate only PostgreSQL JSON-row projection, row locks and timestamp
    // syntax. Authorization predicates and bound parameters run as written.
    const sqlite = sql.replace(/public\./g, '').replace(/to_jsonb\(s\)->>'access_level'/g, oldSchema ? 'NULL' : 's.access_level')
      .replace(/ FOR UPDATE/g, '').replace(/NOW\(\)/gi, 'CURRENT_TIMESTAMP')
      .replace(/\$(\d+)/g, (_, number) => { binds.push(args[Number(number) - 1]); return '?' })
    const rows = db.prepare(sqlite).all(...binds).map(row => ({ ...row }))
    return { rows, rowCount: rows.length }
  }
  const pool = {
    query,
    async connect() {
      let unlock
      return {
        async query(sql, args) {
          if (sql === 'BEGIN') {
            const previous = lock
            lock = new Promise(resolve => { unlock = resolve })
            await previous
          }
          return query(sql, args, 'client')
        },
        release(discard) { releases.push(discard); unlock?.() },
      }
    },
  }
  const staffAuth = load('lib/staff-auth.ts', { 'server-only': {}, '@/lib/db': { pool }, 'next/headers': { cookies: async () => ({ get: key => jar.has(key) ? { value: jar.get(key) } : undefined }) }, '@/lib/staff-access': access })
  const passwords = { getAdminSessionVersion: async () => ownerVersion, getAdminSecurityState: async () => ({ passwordHash: null, sessionVersion: ownerVersion }) }
  const adminAuth = load('lib/admin-auth.ts', { '@/lib/staff-auth': staffAuth, '@/lib/admin-passwords': passwords, 'next/headers': { cookies: async () => ({ get: key => jar.has(key) ? { value: jar.get(key) } : undefined }) } })
  const invites = load('lib/staff-invites.ts', { 'server-only': {}, '@/lib/db': { pool }, '@/emails/staff-invite': { default: () => null }, '@/lib/mailer': { emailFromAddress: () => 'example@example.test', sendReactEmail: () => assert.fail('No invitation email may be sent in auth tests') } })
  const dependencies = { '@/lib/db': { pool }, '@/lib/staff-auth': staffAuth, '@/lib/admin-auth': adminAuth, '@/lib/admin-passwords': passwords, '@/lib/staff-access': access, '@/lib/session-cookie': cookieOptions, '@/lib/staff-invites': invites }
  dependencies['@/lib/staff-management'] = load('lib/staff-management.ts', { ...dependencies, 'server-only': {} })
  dependencies['@/lib/staff-management-http'] = load('lib/staff-management-http.ts', { ...dependencies, 'server-only': {} })
  return {
    db, jar, pool, queries, releases, staffAuth, adminAuth, dependencies,
    route: path => load(path, dependencies),
    token: (overrides = {}) => staffAuth.createStaffToken({ ...staff, ...overrides }, 0).token,
    signStaff: payload => { const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${encoded}.${createHmac('sha256', secret).update(encoded).digest('base64url')}` },
    setOwnerVersion: value => { ownerVersion = value },
    failCredentialSave: value => { failCredentialSave = value },
    failAuditSave: value => { failAuditSave = value },
    invite(token = 'valid-invitation-token-for-local-tests-123') { db.prepare('INSERT INTO staff_invites(staff_id,token_hash,expires_at) VALUES(?,?,?)').run(staff.id, createHash('sha256').update(`${token}:${secret}`).digest('hex'), '2099-01-01 00:00:00'); return token },
  }
}

test('staff grants are live, names are live, and a signed access claim never elevates a limited account', async () => {
  const f = fixture()
  const token = f.token({ name: 'Old Person', accessLevel: 'all' })
  assert.equal(JSON.parse(Buffer.from(token.split('.')[0], 'base64url')).accessLevel, undefined)
  const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url'))
  f.jar.set(f.staffAuth.STAFF_COOKIE, f.signStaff({ ...payload, accessLevel: 'all' }))
  assert.equal((await f.staffAuth.getStaffSession()).name, 'Current Person')
  assert.equal((await f.staffAuth.getStaffSession()).accessLevel, 'limited')
  assert.equal(await f.adminAuth.getAdminSession(), null)
  f.db.prepare('UPDATE staff_members SET access_level=? WHERE id=?').run('all', staff.id)
  assert.deepEqual(await f.adminAuth.getAdminSession(), { email: staff.email, source: 'staff', staffId: staff.id, name: staff.name, staffRole: staff.role })
  assert.equal(await f.adminAuth.getOwnerAdminSession(), null)
  f.db.prepare('UPDATE staff_members SET access_level=? WHERE id=?').run('limited', staff.id)
  assert.equal(await f.adminAuth.getAdminSession(), null)
  f.db.close()
})

test('portal login and invitation routes handle the actual NextRequest loopback origin before validating empty input', async () => {
  const f = fixture()
  try {
    for (const path of ['app/api/admin/auth/login/route.ts', 'app/api/staff/auth/login/route.ts', 'app/api/portal/auth/login/route.ts', 'app/api/staff/accept-invite/route.ts']) {
      const post = f.route(path).POST
      const localRequest = suppliedOrigin => new NextRequest('http://127.0.0.1:3100/api/auth-test', { method: 'POST', headers: { host: '127.0.0.1:3100', origin: suppliedOrigin, 'content-type': 'application/json' }, body: '{}' })
      assert.equal((await post(localRequest('http://127.0.0.1:3100'))).status, 400, path)
      assert.equal((await post(localRequest('http://localhost:3100'))).status, 403, path)
    }
    assert.equal(f.queries.length, 0, 'invalid empty input must not read or change authentication storage')
  } finally { f.db.close() }
})

test('old schemas and unknown grants default to limited while current all-access grants retain the department role', async () => {
  for (const options of [{ oldSchema: true }, { accessLevel: 'owner' }, { accessLevel: null }]) {
    const f = fixture(options)
    f.jar.set(f.staffAuth.STAFF_COOKIE, f.token())
    assert.equal((await f.staffAuth.getStaffSession()).accessLevel, 'limited')
    assert.equal(await f.adminAuth.getAdminSession(), null)
    assert.match(f.queries.find(query => query.sql.includes('to_jsonb')).sql, /coalesce\(to_jsonb\(s\)->>'access_level', 'limited'\)/)
    f.db.close()
  }
  const f = fixture({ accessLevel: 'all' })
  for (const role of access.STAFF_ROLES) {
    f.db.prepare('UPDATE staff_members SET role=?').run(role)
    f.jar.set(f.staffAuth.STAFF_COOKIE, f.token({ role }))
    assert.equal((await f.adminAuth.getAdminSession()).staffRole, role)
    assert.equal(f.staffAuth.staffHome(role, 'all'), '/admin/workspace')
  }
  assert.equal(f.staffAuth.staffHome('sales_agent'), '/staff/sales')
  assert.equal(f.staffAuth.staffHome('support_team', 'limited'), '/staff/support')
  assert.equal(f.staffAuth.staffHome('developer_team', 'limited'), '/staff/developer')
  assert.equal(f.staffAuth.staffHome('buying_team', 'limited'), '/staff/operations')
  assert.equal(f.staffAuth.staffHome('finance_team', 'limited'), '/staff/operations')
  f.db.close()
})

test('buying and finance individual logins and invitation setup honor their live limited grant and department', async () => {
  for (const role of ['buying_team', 'finance_team']) {
    const f = fixture()
    f.db.prepare('UPDATE staff_members SET role=?').run(role)
    const login = f.route('app/api/staff/auth/login/route.ts').POST
    const response = await login(request('/api/staff/auth/login', { email: staff.email, password: staffPassword }))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { success: true, role, accessLevel: 'limited', redirectTo: '/staff/operations' })
    f.jar.set(f.staffAuth.STAFF_COOKIE, f.token({ role }))
    assert.equal((await f.staffAuth.getStaffSession()).role, role)
    assert.equal(await f.adminAuth.getAdminSession(), null)
    const token = f.invite()
    const accepted = await f.route('app/api/staff/accept-invite/route.ts').POST(request('/api/staff/accept-invite', { token, staffId: staff.id, password: 'New-department-password-123' }))
    assert.equal(accepted.status, 200)
    assert.ok(f.db.prepare('SELECT accepted_at FROM staff_invites').get().accepted_at)
    assert.equal(f.db.prepare('SELECT access_level FROM staff_members').get().access_level, 'limited')
    assert.equal(await f.staffAuth.getStaffSession(), null, 'Password setup revokes the old credential version')
    f.db.close()
  }
})

test('inactive, reassigned, version-revoked, deleted and invalidly signed staff sessions fail closed', async () => {
  for (const sql of ["UPDATE staff_members SET status='inactive'", "UPDATE staff_members SET role='support_team'", "UPDATE staff_members SET email='different@example.test'", 'UPDATE staff_credentials SET session_version=1', 'DELETE FROM staff_members']) {
    const f = fixture({ accessLevel: 'all' }); f.jar.set(f.staffAuth.STAFF_COOKIE, f.token()); f.db.exec(sql)
    assert.equal(await f.staffAuth.getStaffSession(), null)
    assert.equal(await f.adminAuth.getAdminSession(), null)
    f.db.close()
  }
  const f = fixture({ accessLevel: 'all' })
  for (const token of [f.token() + '.extra', f.token().slice(0, -3) + 'abc', f.signStaff({ ...staff, v: 0, exp: Date.now() / 1000 - 1 }), f.signStaff({ ...staff, v: -1, exp: Date.now() / 1000 + 60 })]) {
    f.jar.set(f.staffAuth.STAFF_COOKIE, token)
    assert.equal(await f.staffAuth.getStaffSession(), null)
  }
  f.db.close()
})

test('a stale owner cookie cannot give a limited or invalid staff session owner access', async () => {
  const f = fixture()
  f.jar.set(f.adminAuth.ADMIN_COOKIE, f.adminAuth.generateAdminToken('owner@example.test', 0))
  assert.deepEqual(await f.adminAuth.getAdminSession(), { email: 'owner@example.test', source: 'owner', sessionVersion: 0 })
  for (const token of [f.token(), 'invalid-staff-token']) {
    f.jar.set(f.staffAuth.STAFF_COOKIE, token)
    assert.equal(await f.adminAuth.getAdminSession(), null)
    assert.equal(await f.adminAuth.getOwnerAdminSession(), null)
  }
  f.jar.delete(f.staffAuth.STAFF_COOKIE)
  f.setOwnerVersion(1)
  assert.equal(await f.adminAuth.getAdminSession(), null)
  f.db.close()
})

test('both historical staff password encodings work and malformed stored digests never authenticate', async () => {
  const f = fixture()
  const legacy = `scrypt:${salt}:${scryptSync(staffPassword, Buffer.from(salt, 'hex'), 64).toString('hex')}`
  for (const encoded of [staffHash, legacy, await f.staffAuth.hashStaffPassword(staffPassword)]) {
    assert.equal(await f.staffAuth.verifyStaffPassword(staffPassword, encoded), true)
    assert.equal(await f.staffAuth.verifyStaffPassword('wrong password', encoded), false)
  }
  for (const encoded of [`scrypt:${salt}:zz`, `scrypt:${salt}:00`, `scrypt:${salt}:${'0'.repeat(128)}:extra`]) assert.equal(await f.staffAuth.verifyStaffPassword(staffPassword, encoded), false)
  const ownerPasswords = load('lib/admin-passwords.ts', { 'server-only': {}, '@/lib/db': { pool: f.pool } })
  assert.equal(await ownerPasswords.verifyPassword(staffPassword, legacy), true)
  assert.equal(await ownerPasswords.verifyPassword('wrong password', legacy), false)
  assert.equal(await ownerPasswords.verifyPassword('any password', `scrypt:${salt}:zz`), false)
  f.db.close()
})

test('both staff login endpoints use the stored grant and clear owner cookies when switching accounts', async () => {
  for (const route of ['portal', 'staff']) {
    const f = fixture()
    const POST = f.route(`app/api/${route}/auth/login/route.ts`).POST
    for (const [level, home] of [['limited', '/staff/sales'], ['all', '/admin/workspace']]) {
      f.db.prepare('UPDATE staff_members SET access_level=?').run(level)
      const response = await POST(request(`/api/${route}/auth/login`, { email: staff.email, password: staffPassword, accessLevel: level === 'all' ? 'limited' : 'all' }))
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), { success: true, role: 'sales_agent', accessLevel: level, redirectTo: home })
      assert.equal(response.cookies.get(f.adminAuth.ADMIN_COOKIE).maxAge, 0)
      assert.ok(response.cookies.get(f.staffAuth.STAFF_COOKIE).value)
    }
    const blocked = await POST(request(`/api/${route}/auth/login`, { email: staff.email, password: staffPassword }, 'https://attacker.test'))
    assert.equal(blocked.status, 403)
    f.db.close()
  }
})

test('owner password and GitHub login clear staff cookies; both logout routes clear both accounts', async () => {
  const f = fixture()
  for (const route of ['portal', 'admin']) {
    const response = await f.route(`app/api/${route}/auth/login/route.ts`).POST(request(`/api/${route}/auth/login`, { email: 'owner@example.test', password: process.env.ADMIN_PASSWORD }))
    assert.equal(response.status, 200)
    assert.ok(response.cookies.get(f.adminAuth.ADMIN_COOKIE).value)
    assert.equal(response.cookies.get(f.staffAuth.STAFF_COOKIE).maxAge, 0)
  }
  const originalFetch = global.fetch
  try {
    global.fetch = async url => Response.json(String(url).includes('access_token') ? { access_token: 'local-test-oauth-token' } : { id: 123 })
    const callback = load('app/api/portal/auth/github/callback/route.ts', { ...f.dependencies, '@/lib/github-admin-oauth': { getPublicAppOrigin: () => 'https://store.example', getAllowedGitHubAdminIds: () => new Set(['123']), getGitHubOAuthCredentials: () => ({ clientId: 'test-client', clientSecret: 'test-secret' }) } })
    const response = await callback.GET(new NextRequest('https://store.example/api/portal/auth/github/callback?code=test-code&state=test-state', { headers: { cookie: 'auapw_github_oauth_state=test-state' } }))
    assert.equal(response.status, 307)
    assert.ok(response.cookies.get(f.adminAuth.ADMIN_COOKIE).value)
    assert.equal(response.cookies.get(f.staffAuth.STAFF_COOKIE).maxAge, 0)
  } finally { global.fetch = originalFetch }
  for (const role of ['admin', 'staff']) {
    const response = await f.route(`app/api/${role}/auth/logout/route.ts`).POST(request(`/api/${role}/auth/logout`, {}))
    assert.equal(response.cookies.get(f.adminAuth.ADMIN_COOKIE).maxAge, 0)
    assert.equal(response.cookies.get(f.staffAuth.STAFF_COOKIE).maxAge, 0)
    if (role === 'admin') assert.equal(response.headers.get('location'), 'https://store.example/admin/login')
  }
  f.db.close()
})

test('invite activation consumes once with credential save in the same locked transaction and clears both cookies', async () => {
  const f = fixture({ accessLevel: 'all' }), token = f.invite()
  const POST = f.route('app/api/staff/accept-invite/route.ts').POST
  const responses = await Promise.all([1, 2].map(() => POST(request('/api/staff/accept-invite', { staffId: staff.id, token, password: 'New-staff-password-123' }))))
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 410])
  const success = responses.find(response => response.status === 200)
  assert.equal(success.cookies.get(f.adminAuth.ADMIN_COOKIE).maxAge, 0)
  assert.equal(success.cookies.get(f.staffAuth.STAFF_COOKIE).maxAge, 0)
  assert.equal((await success.json()).redirectTo, '/staff/login')
  assert.equal(f.db.prepare('SELECT session_version FROM staff_credentials').get().session_version, 1)
  assert.equal(f.db.prepare('SELECT count(*) n FROM staff_invites WHERE consumed_at IS NOT NULL').get().n, 1)
  const audit = f.db.prepare('SELECT * FROM staff_access_events').get()
  assert.equal(audit.actor_id, staff.id)
  assert.equal(audit.actor_name, staff.name)
  assert.equal(audit.action, 'invitation_accepted')
  assert.doesNotMatch(JSON.stringify(audit), /valid-invitation|New-staff-password|password_hash|scrypt/)
  const transactional = f.queries.filter(query => /FOR UPDATE|UPDATE staff_invites SET consumed_at|INSERT INTO staff_credentials/.test(query.sql))
  assert.ok(transactional.every(query => query.source === 'client'))
  assert.ok(f.queries.findIndex(query => /FOR UPDATE/.test(query.sql)) < f.queries.findIndex(query => /UPDATE staff_invites SET consumed_at/.test(query.sql)))
  f.db.close()
})

test('failed credential writes roll invitation consumption back, and revoked or inactive invites cannot reset a password', async () => {
  const f = fixture(), token = f.invite()
  const POST = f.route('app/api/staff/accept-invite/route.ts').POST
  const body = { staffId: staff.id, token, password: 'New-staff-password-123' }
  f.failCredentialSave(true)
  assert.equal((await POST(request('/api/staff/accept-invite', body))).status, 503)
  assert.equal(f.db.prepare('SELECT consumed_at FROM staff_invites').get().consumed_at, null)
  assert.equal(f.db.prepare('SELECT password_hash FROM staff_credentials').get().password_hash, staffHash)
  f.failCredentialSave(false)
  f.failAuditSave(true)
  assert.equal((await POST(request('/api/staff/accept-invite', body))).status, 503)
  assert.equal(f.db.prepare('SELECT consumed_at FROM staff_invites').get().consumed_at, null)
  assert.equal(f.db.prepare('SELECT password_hash FROM staff_credentials').get().password_hash, staffHash)
  f.failAuditSave(false)
  f.db.exec("UPDATE staff_invites SET consumed_at=CURRENT_TIMESTAMP")
  assert.equal((await POST(request('/api/staff/accept-invite', body))).status, 410)
  f.db.exec("UPDATE staff_invites SET consumed_at=NULL; UPDATE staff_members SET status='inactive'")
  assert.equal((await POST(request('/api/staff/accept-invite', body))).status, 410)
  assert.equal(f.db.prepare('SELECT password_hash FROM staff_credentials').get().password_hash, staffHash)
  assert.equal((await POST(request('/api/staff/accept-invite', body, 'https://attacker.test'))).status, 403)
  f.db.close()
})

test('all-access staff cannot change owner security and notification sends require a current session and same origin', async () => {
  const f = fixture({ accessLevel: 'all' })
  f.jar.set(f.staffAuth.STAFF_COOKIE, f.token())
  const mutations = []
  const security = load('app/api/admin/security/passwords/route.ts', { ...f.dependencies, '@/lib/admin-passwords': { ...f.dependencies['@/lib/admin-passwords'], verifyCurrentAdminPassword: async () => { mutations.push('verify'); return true }, saveAdminPassword: async () => mutations.push('save'), listStaffPasswordStates: async () => [] }, '@/lib/staff-management': { setStaffCredentials: async () => mutations.push('staff-password') } })
  assert.equal((await security.GET()).status, 403)
  assert.equal((await security.POST(request('/api/admin/security/passwords', { action: 'change-admin', currentPassword: process.env.ADMIN_PASSWORD, newPassword: 'Another-password-123' }))).status, 403)
  assert.deepEqual(mutations, [])
  const notifications = load('app/api/notifications/send/route.ts', { ...f.dependencies, '@/lib/notifications': { sendNotification: async () => { mutations.push('notification'); return { sent: true } } } })
  assert.equal((await notifications.POST(request('/api/notifications/send', { type: 'order', recipient: 'test@example.test', data: {} }, 'https://attacker.test'))).status, 403)
  f.db.exec("UPDATE staff_members SET access_level='limited'")
  assert.equal((await notifications.POST(request('/api/notifications/send', { type: 'order', recipient: 'test@example.test', data: {} }))).status, 401)
  assert.deepEqual(mutations, [])
  f.jar.delete(f.staffAuth.STAFF_COOKIE)
  f.jar.set(f.adminAuth.ADMIN_COOKIE, f.adminAuth.generateAdminToken('owner@example.test', 0))
  assert.equal((await security.POST(request('/api/admin/security/passwords', { action: 'change-admin', currentPassword: process.env.ADMIN_PASSWORD, newPassword: 'Another-password-123' }))).status, 200)
  assert.deepEqual(mutations, ['verify', 'save'])
  f.db.close()
})
