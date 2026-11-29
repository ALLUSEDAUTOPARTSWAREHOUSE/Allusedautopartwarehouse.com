const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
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
  let tick = 0, session = { email: ' OWNER@EXAMPLE.TEST ', source: 'owner' }, failAudit = false, failEmail = false, mailResult = null, clock = new Date('2026-11-28T12:05:00Z'), lock = Promise.resolve()
  const now = () => `2026-11-28T12:00:${String(Math.floor(tick / 1000)).padStart(2, '0')}.${String(++tick % 1000).padStart(3, '0')}000Z`
  db.function('test_now', now)
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,phone TEXT,role TEXT,department TEXT,title TEXT,status TEXT,notes TEXT,access_level TEXT NOT NULL DEFAULT 'limited' CHECK(access_level IN ('limited','all')),createdAt TEXT,updatedAt TEXT);
    CREATE UNIQUE INDEX staff_members_email_key ON staff_members(lower(trim(email)));
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,password_hash TEXT,session_version INTEGER NOT NULL DEFAULT 0,updated_at TEXT);
    CREATE TABLE staff_invites(id INTEGER PRIMARY KEY,staff_id TEXT,token_hash TEXT,expires_at TEXT,consumed_at TEXT,created_at TEXT,accepted_at TEXT,request_id TEXT UNIQUE,requested_by TEXT,request_hash TEXT,delivery_state TEXT,delivery_recorded_at TEXT,provider_id TEXT);
    CREATE TABLE staff_access_events(id TEXT PRIMARY KEY,actor_id TEXT,actor_email TEXT,actor_name TEXT,actor_source TEXT,staff_id TEXT,action TEXT,previous_state TEXT,next_state TEXT,changed_fields TEXT,command_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO staff_members VALUES('staff_existing','Existing Person','existing@example.test',NULL,'sales_agent',NULL,NULL,'active',NULL,'limited','2026-11-28T10:00:00.000000Z','2026-11-28T10:00:00.000000Z');
    INSERT INTO staff_members VALUES('staff_admin','Full Access','full@example.test',NULL,'support_team',NULL,NULL,'active',NULL,'all','2026-11-28T10:00:00.000000Z','2026-11-28T10:00:00.000000Z');
    INSERT INTO staff_credentials VALUES('staff_existing','old-hash',3,'2026-11-28T10:00:00Z');
    INSERT INTO staff_invites(staff_id,token_hash,expires_at,created_at) VALUES('staff_existing','old-token','2026-12-01T00:00:00Z','2026-11-28T10:00:00Z');`)
  const calls = [], emails = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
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
    createInvite: async (id, client, metadata) => { await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND consumed_at IS NULL', [id]); const token = `test-token-${tick++}`; await client.query('INSERT INTO public.staff_invites(staff_id,token_hash,expires_at,created_at,request_id,requested_by,request_hash,delivery_state) VALUES($1,$2,$3,NOW(),$4,$5,$6,$7)', [id, token, '2026-12-01T00:00:00Z', metadata.id, metadata.actorId, metadata.hash, 'sending']); return token },
    revokeInvite: async (token, id, client) => { await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND token_hash=$2 AND consumed_at IS NULL', [id, token]) },
    sendInvite: async input => { emails.push(input); return mailResult || (failEmail ? { ok: false, deliveryState: 'rejected', error: 'provider-private-error' } : { ok: true, deliveryState: 'accepted', providerId: 'test-provider-id' }) },
    now: () => clock,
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
    setSession(value) { session = value }, setFailAudit(value) { failAudit = value }, setFailEmail(value) { failEmail = value }, setMailResult(value) { mailResult = value }, setNow(value) { clock = new Date(value) },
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
  const result = await f.service.inviteStaffMember('staff_existing', { requestId: randomUUID() })
  assert.equal(result.success, true); assert.match(f.emails[0].inviteUrl, /^https:\/\/store\.example\.test\/staff\/accept-invite#/)
  assert.doesNotMatch(JSON.stringify(result), /test-token/)
  f.setFailEmail(true)
  const rejected = await f.service.inviteStaffMember('staff_existing', { requestId: randomUUID() })
  assert.equal(rejected.invitation.status, 'failed'); assert.equal(rejected.invitation.deliveryState, 'rejected')
  assert.ok(f.invites().every(invite => invite.consumed_at))
  assert.equal(f.events().at(-1).action, 'invitation_delivery_failed')
  assert.doesNotMatch(JSON.stringify(f.events()), /test-token|provider-private-error/)
  f.db.close()
})

test('invitation provider acceptance stays pending; exact retries are idempotent and actor/payload bound', async () => {
  const f = fixture(), requestId = randomUUID(), input = { requestId, expectedUpdatedAt: f.row().updatedAt }
  const [first, retry] = await Promise.all([f.service.inviteStaffMember('staff_existing', input), f.service.inviteStaffMember('staff_existing', input)])
  assert.equal(first.invitation.status, 'pending'); assert.equal(first.invitation.deliveryState, 'accepted')
  assert.equal(retry.duplicate, true); assert.equal(f.emails.length, 1)
  assert.equal(f.invites().filter(row => row.request_id === requestId).length, 1)
  assert.equal((await f.service.getStaffInvitation('staff_existing', requestId)).invitation.status, 'pending')
  await assert.rejects(f.service.inviteStaffMember('staff_existing', { requestId }), error => error.code === 'INVITATION_REQUEST_CONFLICT')
  f.setSession({ email: 'full@example.test', source: 'staff', staffId: 'staff_admin' })
  await assert.rejects(f.service.inviteStaffMember('staff_existing', input), error => error.code === 'INVITATION_REQUEST_CONFLICT')
  assert.equal(f.emails.length, 1)
  const shown = await f.service.listStaffProfiles()
  assert.equal(shown.staff.find(row => row.id === 'staff_existing').invitation.status, 'pending')
  assert.equal(shown.staff.find(row => row.id === 'staff_admin').invitation.status, 'not_invited')
  assert.doesNotMatch(JSON.stringify(shown), /token_hash|test-token|request_hash|provider_id/)
  f.db.close()
})

test('ambiguous email result retains a valid link and repeated request never automatically sends again', async () => {
  const f = fixture(), requestId = randomUUID()
  f.setMailResult({ ok: false, deliveryState: 'unknown', error: 'private-provider-timeout' })
  const result = await f.service.inviteStaffMember('staff_existing', { requestId })
  assert.equal(result.invitation.status, 'pending'); assert.equal(result.invitation.deliveryState, 'unknown')
  assert.equal(f.invites().at(-1).consumed_at, null)
  await f.service.inviteStaffMember('staff_existing', { requestId })
  assert.equal(f.emails.length, 1)
  assert.doesNotMatch(JSON.stringify(result), /test-token|private-provider/)
  const revoked = await f.service.revokeStaffInvitations('staff_existing', { expectedUpdatedAt: f.row().updatedAt })
  assert.equal(revoked.invitation.status, 'revoked'); assert.ok(f.invites().at(-1).consumed_at)
  assert.equal(f.events().at(-1).action, 'invitations_revoked')
  f.db.close()
})

test('blocked email and unavailable audit are explicit, and a failed preparation cannot send or revoke a valid link', async () => {
  const f = fixture()
  f.setFailAudit(true)
  await assert.rejects(f.service.inviteStaffMember('staff_existing', { requestId: randomUUID() }), error => error.status === 503)
  assert.equal(f.emails.length, 0); assert.equal(f.invites().length, 1); assert.equal(f.invites()[0].consumed_at, null)
  f.setFailAudit(false); f.setMailResult({ ok: false, deliveryState: 'not_attempted', error: 'Secret configuration detail' })
  const result = await f.service.inviteStaffMember('staff_existing', { requestId: randomUUID() })
  assert.equal(result.invitation.status, 'failed'); assert.equal(result.invitation.deliveryState, 'not_attempted')
  assert.ok(f.invites().at(-1).consumed_at)
  assert.doesNotMatch(JSON.stringify(result), /Secret configuration detail|test-token/)
  f.db.close()
})

test('completed setup is the only accepted state; revoked and expired links are not accepted', () => {
  const row = { request_id: randomUUID(), created_at: '2026-11-28T12:00:00Z', expires_at: '2026-12-01T12:00:00Z', delivery_state: 'accepted', consumed_at: null, accepted_at: null }
  const now = new Date('2026-11-28T12:30:00Z')
  assert.equal(management.staffInvitationSummary(row, now).status, 'pending')
  assert.equal(management.staffInvitationSummary({ ...row, consumed_at: now }, now).status, 'revoked')
  assert.equal(management.staffInvitationSummary({ ...row, consumed_at: now, accepted_at: now }, now).status, 'accepted')
  assert.equal(management.staffInvitationSummary(row, new Date('2026-12-02')).status, 'expired')
  assert.equal(management.staffInvitationSummary({ ...row, delivery_state: 'sending' }, now).deliveryState, 'unknown')
})

test('new buying and finance profiles stay Limited and role changes revoke sessions and invitation links', async () => {
  const f = fixture()
  for (const role of ['buying_team', 'finance_team']) {
    const result = await f.service.createStaffProfile({ ...newProfile, email: `${role}@example.test`, role })
    assert.equal(result.staff.role, role); assert.equal(result.staff.accessLevel, 'limited')
    assert.equal(f.credential(result.staff.id), undefined)
  }
  for (const role of ['buying_team', 'finance_team']) await f.service.updateStaffProfile('staff_existing', { role })
  assert.equal(f.credential().session_version, 5); assert.ok(f.invites()[0].consumed_at)
  assert.equal(f.row().access_level, 'limited')
  f.db.close()
})

test('invitation HTTP endpoints authenticate, enforce strict origin/body and make GET read-only', async () => {
  const f = fixture(), requestId = randomUUID()
  f.setSession(null)
  for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await f.routes.invite[method](request(method, method === 'POST' ? { requestId } : undefined), context())).status, 401)
  f.setSession({ email: 'owner@example.test', source: 'owner' })
  assert.equal((await f.routes.invite.POST(request('POST', { requestId }, 'https://evil.test'), context())).status, 403)
  assert.equal((await f.routes.invite.DELETE(request('DELETE', {}, 'https://evil.test'), context())).status, 403)
  assert.equal((await f.routes.invite.POST(request('POST', { requestId, accessLevel: 'all' }), context())).status, 400)
  assert.equal((await f.routes.invite.POST(request('POST', { requestId, payload: 'x'.repeat(2000) }), context())).status, 413)
  assert.equal((await f.routes.invite.POST(request('POST', {}), context())).status, 400)
  const get = await f.routes.invite.GET(request('GET'), context())
  assert.equal(get.status, 200); assert.match(get.headers.get('cache-control'), /no-store/)
  assert.equal(f.emails.length, 0); assert.equal(f.events().length, 0)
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
