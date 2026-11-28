const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/staff-access.ts')
const management = load('lib/staff-management.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': { getAdminSession: async () => null, isAllowedAdminEmail: email => email.trim().toLowerCase() === 'owner@example.test' }, '@/lib/staff-auth': {}, '@/lib/staff-invites': {}, '@/lib/staff-access': policy })
const requestHelpers = load('lib/staff-management-http.ts', { 'server-only': {}, '@/lib/staff-management': management })
const newProfile = { name: 'Test Person', email: 'person@example.test', role: 'sales_agent' }

function fixture() {
  const db = new DatabaseSync(':memory:')
  let tick = 0, session = { email: ' OWNER@EXAMPLE.TEST ', source: 'owner' }, failAudit = false, failEmail = false, lock = Promise.resolve()
  const now = () => `2026-11-28T12:00:${String(Math.floor(tick / 1000)).padStart(2, '0')}.${String(++tick % 1000).padStart(3, '0')}000Z`
  db.function('test_now', now)
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,phone TEXT,role TEXT,department TEXT,title TEXT,status TEXT,notes TEXT,access_level TEXT NOT NULL DEFAULT 'limited' CHECK(access_level IN ('limited','all')),createdAt TEXT,updatedAt TEXT);
    CREATE UNIQUE INDEX staff_members_email_key ON staff_members(lower(trim(email)));
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,password_hash TEXT,session_version INTEGER NOT NULL DEFAULT 0,updated_at TEXT);
    CREATE TABLE staff_invites(id INTEGER PRIMARY KEY,staff_id TEXT,token_hash TEXT,expires_at TEXT,consumed_at TEXT,created_at TEXT);
    CREATE TABLE staff_access_events(id TEXT PRIMARY KEY,actor_id TEXT,actor_email TEXT,actor_name TEXT,actor_source TEXT,staff_id TEXT,action TEXT,previous_state TEXT,next_state TEXT,changed_fields TEXT,command_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO staff_members VALUES('staff_existing','Existing Person','existing@example.test',NULL,'sales_agent',NULL,NULL,'active',NULL,'limited','2026-11-28T10:00:00.000000Z','2026-11-28T10:00:00.000000Z');
    INSERT INTO staff_members VALUES('staff_admin','Full Access','full@example.test',NULL,'support_team',NULL,NULL,'active',NULL,'all','2026-11-28T10:00:00.000000Z','2026-11-28T10:00:00.000000Z');
    INSERT INTO staff_credentials VALUES('staff_existing','old-hash',3,'2026-11-28T10:00:00Z');
    INSERT INTO staff_invites(staff_id,token_hash,expires_at,created_at) VALUES('staff_existing','old-token','2026-12-01T00:00:00Z','2026-11-28T10:00:00Z');`)
  const calls = [], emails = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (failAudit && sql.includes('INSERT INTO public.staff_access_events')) throw Error('provider-secret audit error')
    const values = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR (UPDATE|SHARE)/g, '')
      .replace(/to_char\("(createdAt|updatedAt)",'[^']+'\)/g, '"$1"')
      .replace(/::text/g, '').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, n) => { values.push(args[Number(n) - 1] ?? null); return '?' })
    try {
      const rows = db.prepare(translated).all(...values).map(row => ({ ...row }))
      return { rows, rowCount: /^\s*SELECT/i.test(translated) ? rows.length : rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      throw error
    }
  }
  const database = { query: (sql, args) => query(sql, args), async connect() {
    let unlock
    return { async query(sql, args) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql) } finally { unlock?.(); unlock = null }; return { rows: [] } }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const service = management.createStaffManagementService({
    database, session: async () => session, hashPassword: async password => `hashed:${password}`,
    createInvite: async (id, client) => { await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND consumed_at IS NULL', [id]); const token = `test-token-${tick++}`; await client.query('INSERT INTO public.staff_invites(staff_id,token_hash,expires_at,created_at) VALUES($1,$2,$3,NOW())', [id, token, '2026-12-01T00:00:00Z']); return token },
    revokeInvite: async (token, id, client) => { await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND token_hash=$2 AND consumed_at IS NULL', [id, token]) },
    sendInvite: async input => { emails.push(input); if (failEmail) throw Error('provider-private-error') },
    inviteOrigin: () => 'https://store.example.test/some/path',
  })
  const dependencies = { 'next/cache': { revalidatePath: path => revalidated.push(path) }, '@/lib/staff-access': policy, '@/lib/staff-management': { ...management, ...service }, '@/lib/staff-management-http': requestHelpers }
  return {
    db, calls, emails, revalidated, service,
    routes: {
      collection: load('app/api/admin/staff/route.ts', dependencies),
      profile: load('app/api/admin/staff/[id]/route.ts', dependencies),
      credentials: load('app/api/admin/staff/[id]/credentials/route.ts', dependencies),
      invite: load('app/api/admin/staff/[id]/invite/route.ts', dependencies),
    },
    setSession(value) { session = value }, setFailAudit(value) { failAudit = value }, setFailEmail(value) { failEmail = value },
    row: (id = 'staff_existing') => db.prepare('SELECT * FROM staff_members WHERE id=?').get(id),
    events: () => db.prepare('SELECT * FROM staff_access_events ORDER BY rowid').all(),
    credential: (id = 'staff_existing') => db.prepare('SELECT * FROM staff_credentials WHERE staff_id=?').get(id),
    invites: (id = 'staff_existing') => db.prepare('SELECT * FROM staff_invites WHERE staff_id=?').all(id),
  }
}
const context = (id = 'staff_existing') => ({ params: Promise.resolve({ id }) })
function request(method, body, origin = 'https://admin.example.test') {
  return new Request('https://admin.example.test/api/admin/staff', { method, headers: { origin, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
}

test('profile validation is strict, keeps department roles and requires explicit all-access creation confirmation', () => {
  assert.equal(policy.staffCreateSchema.parse(newProfile).accessLevel, 'limited')
  assert.equal(policy.staffCreateSchema.safeParse({ ...newProfile, accessLevel: 'all' }).success, false)
  assert.equal(policy.staffCreateSchema.safeParse({ ...newProfile, accessLevel: 'all', confirmAllAccess: true }).success, true)
  for (const extra of [{ role: 'admin' }, { accessLevel: 'owner' }, { password: 'not-in-profile' }, { actorId: 'forged' }, { phone: 'x'.repeat(31) }]) assert.equal(policy.staffCreateSchema.safeParse({ ...newProfile, ...extra }).success, false)
  assert.equal(policy.normalizeStaffAccessLevel('administrator'), 'limited')
})

test('creation defaults to a limited directory profile, returns complete metadata and audits without provisioning credentials', async () => {
  const f = fixture(), result = await f.service.createStaffProfile(newProfile)
  assert.equal(result.success, true); assert.equal(result.staff.accessLevel, 'limited'); assert.equal(result.provisioning, 'profile_only')
  assert.equal(result.staff.phone, null); assert.ok(result.staff.createdAt); assert.ok(result.staff.updatedAt)
  assert.equal(f.credential(result.staff.id), undefined); assert.equal(f.invites(result.staff.id).length, 0); assert.equal(f.emails.length, 0)
  assert.equal(f.events()[0].actor_id, 'admin:owner@example.test')
  assert.equal(JSON.parse(f.events()[0].next_state).accessLevel, 'limited')
  const all = await f.service.createStaffProfile({ ...newProfile, email: 'all@example.test', accessLevel: 'all', confirmAllAccess: true })
  assert.equal(all.staff.accessLevel, 'all')
  f.db.close()
})

test('duplicate normalized email, stale previews, missing records and unconfirmed all-access grants fail without mutation', async () => {
  const f = fixture()
  await assert.rejects(f.service.createStaffProfile({ ...newProfile, email: ' EXISTING@example.test ' }), error => error.status === 409)
  await assert.rejects(f.service.createStaffProfile({ ...newProfile, email: 'OWNER@example.test' }), error => error.code === 'OWNER_EMAIL_RESERVED')
  await assert.rejects(f.service.updateStaffProfile('staff_existing', { email: 'owner@example.test' }), error => error.code === 'OWNER_EMAIL_RESERVED')
  await assert.rejects(f.service.updateStaffProfile('staff_existing', { accessLevel: 'all' }), error => error.code === 'ALL_ACCESS_CONFIRMATION_REQUIRED')
  await assert.rejects(f.service.updateStaffProfile('staff_existing', { name: 'Changed', expectedUpdatedAt: '2026-01-01T00:00:00.000Z' }), error => error.code === 'STAFF_STALE')
  await assert.rejects(f.service.updateStaffProfile('missing', { name: 'Changed' }), error => error.status === 404)
  await assert.rejects(f.service.deleteStaffProfile('missing'), error => error.status === 404)
  assert.equal(f.row().access_level, 'limited'); assert.equal(f.events().length, 0)
  f.db.close()
})

test('security profile changes revoke credential versions and unused invites, while ordinary edits preserve sessions', async () => {
  const f = fixture()
  let result = await f.service.updateStaffProfile('staff_existing', { accessLevel: 'all', confirmAllAccess: true, expectedUpdatedAt: f.row().updatedAt })
  assert.equal(result.sessionsRevoked, true); assert.equal(result.invitationsRevoked, 1); assert.equal(f.credential().session_version, 4)
  for (const input of [{ role: 'support_team' }, { email: 'changed@example.test' }, { status: 'inactive' }]) await f.service.updateStaffProfile('staff_existing', input)
  assert.equal(f.credential().session_version, 7)
  result = await f.service.updateStaffProfile('staff_existing', { name: 'New Label', notes: 'Private freeform profile notes' })
  assert.equal(result.sessionsRevoked, false); assert.equal(f.credential().session_version, 7)
  assert.doesNotMatch(JSON.stringify(f.events()), /Private freeform|old-hash|old-token|changed@example/)
  f.db.close()
})

test('failed audit rolls back profile access, credential revocation, invites and deletion', async () => {
  const f = fixture(), before = { ...f.row() }
  f.setFailAudit(true)
  await assert.rejects(f.service.updateStaffProfile('staff_existing', { accessLevel: 'all', confirmAllAccess: true }), error => error.status === 503 && !error.message.includes('provider-secret'))
  assert.deepEqual({ ...f.row() }, before); assert.equal(f.credential().session_version, 3); assert.equal(f.invites()[0].consumed_at, null)
  await assert.rejects(f.service.deleteStaffProfile('staff_existing'), error => error.status === 503)
  assert.ok(f.row()); assert.equal(f.credential().session_version, 3)
  await assert.rejects(f.service.setStaffCredentials('staff_existing', { password: 'a-valid-test-password' }), error => error.status === 503)
  assert.equal(f.credential().password_hash, 'old-hash'); assert.equal(f.events().length, 0)
  f.db.close()
})

test('all-access staff cannot remove, deactivate or downgrade themselves and revoked actors fail under the lock', async () => {
  const f = fixture()
  f.setSession({ email: 'full@example.test', source: 'staff', staffId: 'staff_admin', name: 'Full Access' })
  for (const input of [{ accessLevel: 'limited' }, { status: 'inactive' }]) await assert.rejects(f.service.updateStaffProfile('staff_admin', input), error => error.code === 'SELF_ACCESS_CHANGE')
  await assert.rejects(f.service.deleteStaffProfile('staff_admin'), error => error.code === 'SELF_ACCESS_CHANGE')
  await f.service.updateStaffProfile('staff_existing', { name: 'Managed Label' })
  assert.equal(f.events()[0].actor_id, 'staff_admin'); assert.equal(f.events()[0].actor_source, 'staff')
  f.db.prepare('UPDATE staff_members SET access_level=? WHERE id=?').run('limited', 'staff_admin')
  await assert.rejects(f.service.createStaffProfile(newProfile), error => error.code === 'AUTH_REVOKED')
  f.db.close()
})

test('deletion removes login credentials, revokes outstanding invitations and retains historical actor audit', async () => {
  const f = fixture()
  assert.equal((await f.service.deleteStaffProfile('staff_existing', { expectedUpdatedAt: f.row().updatedAt })).success, true)
  assert.equal(f.row(), undefined); assert.equal(f.credential(), undefined); assert.ok(f.invites()[0].consumed_at)
  assert.equal(f.events()[0].action, 'staff_deleted'); assert.equal(JSON.parse(f.events()[0].next_state), null)
  f.db.close()
})

test('credential saves work for both access levels and never expose password/hash in responses or audit', async () => {
  const f = fixture()
  for (const id of ['staff_existing', 'staff_admin']) {
    const result = await f.service.setStaffCredentials(id, { password: 'a-valid-test-password', expectedUpdatedAt: f.row(id).updatedAt })
    assert.equal(result.success, true)
    assert.doesNotMatch(JSON.stringify(result), /a-valid-test-password|hashed:/)
  }
  assert.equal(f.credential().session_version, 4); assert.ok(f.invites()[0].consumed_at)
  assert.doesNotMatch(JSON.stringify(f.events()), /a-valid-test-password|hashed:/)
  await f.service.updateStaffProfile('staff_existing', { status: 'inactive' })
  await assert.rejects(f.service.setStaffCredentials('staff_existing', { password: 'another-test-password' }), error => error.status === 409)
  f.db.close()
})

test('invitations use a configured origin, hide tokens and revoke the exact token after email rejection', async () => {
  const f = fixture()
  const result = await f.service.inviteStaffMember('staff_existing')
  assert.equal(result.success, true); assert.match(f.emails[0].inviteUrl, /^https:\/\/store\.example\.test\/staff\/accept-invite\?/)
  assert.doesNotMatch(JSON.stringify(result), /test-token/)
  f.setFailEmail(true)
  await assert.rejects(f.service.inviteStaffMember('staff_existing'), error => error.code === 'INVITATION_DELIVERY_FAILED')
  assert.ok(f.invites().every(invite => invite.consumed_at))
  assert.equal(f.events().at(-1).action, 'invitation_delivery_failed')
  assert.doesNotMatch(JSON.stringify(f.events()), /test-token|provider-private-error/)
  f.db.close()
})

test('HTTP mutations enforce session, same origin, bounded streamed JSON and strict fields before creating users', async () => {
  const f = fixture()
  f.setSession(null)
  assert.equal((await f.routes.collection.POST(request('POST', newProfile))).status, 401)
  f.setSession({ email: 'owner@example.test', source: 'owner' })
  assert.equal((await f.routes.collection.POST(request('POST', newProfile, 'https://evil.test'))).status, 403)
  assert.equal((await f.routes.collection.POST(request('POST', { ...newProfile, accessLevel: 'all' }))).status, 400)
  assert.equal((await f.routes.collection.POST(request('POST', { ...newProfile, actorId: 'forged' }))).status, 400)
  assert.equal((await f.routes.collection.POST(request('POST', { ...newProfile, notes: 'x'.repeat(17000) }))).status, 413)
  assert.equal(f.events().length, 0)
  const response = await f.routes.collection.POST(request('POST', { ...newProfile, accessLevel: 'all', confirmAllAccess: true }))
  assert.equal(response.status, 201); assert.equal((await response.json()).staff.accessLevel, 'all')
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.deepEqual(f.revalidated, ['/admin/team'])
  f.db.close()
})

test('PATCH DELETE credential and invite endpoints return correct stale/missing/auth failures with no fake success', async () => {
  const f = fixture()
  assert.equal((await f.routes.profile.PATCH(request('PATCH', { name: 'Updated' }), context('missing'))).status, 404)
  assert.equal((await f.routes.profile.PATCH(request('PATCH', { name: 'Updated', expectedUpdatedAt: '2026-01-01T00:00:00Z' }), context())).status, 409)
  assert.equal((await f.routes.profile.DELETE(request('DELETE', undefined, 'https://evil.test'), context())).status, 403)
  assert.equal((await f.routes.credentials.PUT(request('PUT', { password: 'too-short' }), context())).status, 400)
  assert.equal((await f.routes.invite.POST(request('POST', { email: 'forged@example.test' }), context())).status, 400)
  const all = await f.routes.profile.PATCH(request('PATCH', { accessLevel: 'all', confirmAllAccess: true, expectedUpdatedAt: f.row().updatedAt }), context())
  assert.equal(all.status, 200); assert.equal((await all.json()).staff.accessLevel, 'all')
  f.db.close()
})

test('missing access audit migration fails closed and no runtime DDL or external email is attempted', async () => {
  const f = fixture()
  f.db.exec('DROP TABLE staff_access_events')
  const response = await f.routes.profile.PATCH(request('PATCH', { accessLevel: 'all', confirmAllAccess: true }), context())
  assert.equal(response.status, 503); assert.equal((await response.json()).code, 'STAFF_STORAGE_UNAVAILABLE')
  assert.equal(f.row().access_level, 'limited'); assert.equal(f.credential().session_version, 3); assert.equal(f.emails.length, 0)
  assert.doesNotMatch(f.calls.map(call => call.sql).join('\n'), /CREATE TABLE|ALTER TABLE/)
  f.db.close()
})
