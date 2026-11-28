import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pbkdf2Sync } from 'node:crypto';
import { createTeamUser, getUserCreationReceipt, userManagementMeta, validateTemporaryPassword, hashTemporaryPassword } from '../src/team-users.js';

const ADMIN = { id: 'fixture-admin', name: 'Fixture Administrator', email: 'admin@example.invalid', role: 'admin', is_active: 1 };
const OTHER_ADMIN = { id: 'fixture-other-admin', name: 'Other Administrator', email: 'other-admin@example.invalid', role: 'admin', is_active: 1 };
const PASSWORD = 'BlueCedar#42Sky!R';
const OTHER_PASSWORD = 'CopperCloud#79Tree!L';

function input(overrides = {}) {
  return { requestId: crypto.randomUUID(), name: 'New Fixture Staff', email: 'new.staff@example.invalid', role: 'staff', password: PASSWORD, ...overrides };
}

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE BINARY UNIQUE,
      password_hash TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'customer', is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      last_login_at TEXT, totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_confirmed_at TEXT, totp_last_step INTEGER, password_changed_at TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0, phone_verified_at TEXT,
      notify_orders INTEGER NOT NULL DEFAULT 1, tax_exempt INTEGER NOT NULL DEFAULT 0,
      tax_exempt_cert TEXT, tax_exempt_expires TEXT
    );
    CREATE TABLE audit_log (
      id TEXT PRIMARY KEY, user_id TEXT, user_name TEXT, action TEXT NOT NULL,
      entity TEXT, entity_id TEXT, detail TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    INSERT INTO settings(key,value) VALUES('require_2fa_sales','0');
  `);
  const schema = readFileSync(new URL('../users-schema.sql', import.meta.url), 'utf8');
  sql.exec(schema);
  const add = sql.prepare('INSERT INTO users(id,name,email,role,password_hash,is_active) VALUES(?,?,?,?,?,?)');
  for (const actor of [ADMIN, OTHER_ADMIN]) add.run(actor.id, actor.name, actor.email, actor.role, 'existing-credential-fixture', actor.is_active);
  const state = { failAudit: false, failReceipt: false, loseAcknowledgment: false, blockReceiptAfterCommit: false, blockReceiptReads: false };
  const queries = [];
  const database = {
    prepare(query) {
      function bound(params) {
        function record() {
          queries.push({ query, params });
          if (state.blockReceiptReads && /^\s*SELECT\b/i.test(query) && /portal_user_creation_requests/i.test(query)) throw new Error('private-receipt-read-fixture');
        }
        function run() {
          record();
          if (state.failAudit && /INSERT\s+INTO\s+["`]?audit_log\b/i.test(query)) throw new Error('private-audit-write-fixture');
          if (state.failReceipt && /INSERT\s+INTO\s+["`]?portal_user_creation_requests\b/i.test(query)) throw new Error('private-receipt-write-fixture');
          const result = sql.prepare(query).run(...params);
          return { success: true, meta: { changes: result.changes } };
        }
        return {
          bind: (...values) => bound(values),
          async first(column) { record(); const row = sql.prepare(query).get(...params) ?? null; return column ? row?.[column] ?? null : row; },
          async all() { record(); return { success: true, results: sql.prepare(query).all(...params) }; },
          async run() { return run(); },
          _runSync: run,
        };
      }
      return bound([]);
    },
    async batch(statements) {
      sql.exec('BEGIN IMMEDIATE');
      let result;
      try {
        result = statements.map(statement => statement._runSync());
        sql.exec('COMMIT');
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
      if (state.loseAcknowledgment) {
        state.loseAcknowledgment = false;
        if (state.blockReceiptAfterCommit) state.blockReceiptReads = true;
        throw new Error('private-lost-acknowledgment-fixture');
      }
      return result;
    },
  };
  // There is deliberately no OPS or outbound service binding: creation must
  // commit completely within IDENTITY and must not require delivery providers.
  const env = { IDENTITY: database };
  const create = (value, actor = ADMIN, verifySession = async () => actor) => createTeamUser(env, actor, value, { verifySession });
  const count = table => sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const counts = () => ({ users: count('users'), audit: count('audit_log'), receipts: count('portal_user_creation_requests') });
  return { sql, schema, state, queries, env, create, counts };
}

function assertNoCredentials(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  assert.ok(!text.includes(PASSWORD));
  assert.ok(!text.includes(OTHER_PASSWORD));
  assert.doesNotMatch(text, /pbkdf2v2\$|password_hash|totp_secret/);
}

test('temporary passwords use the exact source-compatible salted PBKDF2 wire format', async () => {
  assert.doesNotThrow(() => validateTemporaryPassword(PASSWORD, 'new.staff@example.invalid'));
  assert.throws(() => validateTemporaryPassword('short', 'new.staff@example.invalid'));
  const first = await hashTemporaryPassword(PASSWORD);
  const second = await hashTemporaryPassword(PASSWORD);
  const match = first.match(/^pbkdf2v2\$20000\$([a-f0-9]{32})\$([a-f0-9]{64})$/);
  assert.ok(match, 'the staging verifier must be able to read the hash');
  assert.equal(match[2], pbkdf2Sync(PASSWORD, Buffer.from(match[1], 'hex'), 20000, 32, 'sha256').toString('hex'));
  assert.notEqual(first, second, 'each account uses a fresh random salt');
});

test('only active administrators can reach identity storage', async t => {
  const f = fixture(t);
  for (const actor of [null, { ...ADMIN, role: 'sales' }, { ...ADMIN, role: 'manager' }, { ...ADMIN, role: 'toString' }, { ...ADMIN, is_active: 0 }]) {
    await assert.rejects(f.create(input(), actor), error => [401, 403].includes(error.status));
  }
  assert.equal(f.queries.length, 0);
  assert.deepEqual(f.counts(), { users: 2, audit: 0, receipts: 0 });
});

test('manual-user readiness checks inspect schema only and are unavailable to non-admins', async t => {
  const f = fixture(t);
  const denied = await userManagementMeta(f.env, { ...ADMIN, role: 'manager' });
  assert.equal(denied.canCreate, false);
  assert.equal(f.queries.length, 0);
  const ready = await userManagementMeta(f.env, ADMIN);
  assert.equal(ready.canCreate, true);
  assert.equal(ready.storageReady, true);
  assert.ok(f.queries.length > 0);
  assert.ok(f.queries.every(entry => /^SELECT\b[\s\S]+LIMIT 0$/i.test(entry.query)));
  f.sql.exec('DROP TABLE portal_user_creation_requests');
  const missing = await userManagementMeta(f.env, ADMIN);
  assert.equal(missing.canCreate, false);
  assert.equal(missing.storageReady, false);
  assertNoCredentials(missing);
});

test('creation atomically saves one setup-required account, audit and credential-free receipt', async t => {
  const f = fixture(t);
  const value = input({ email: '  NEW.Staff@Example.Invalid  ', name: '  New Fixture Staff  ' });
  const result = await f.create(value);
  assert.equal(result.ok, true);
  assert.equal(result.requestId, value.requestId);
  assert.equal(result.user.email, 'new.staff@example.invalid');
  assert.equal(result.user.name, 'New Fixture Staff');
  assert.equal(result.user.role, 'staff');
  assert.equal(result.user.is_active, 1);
  assert.equal(result.security.mustChangePassword, true);
  assert.ok(result.security.setupUrl);
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
  const account = f.sql.prepare('SELECT * FROM users WHERE id=?').get(result.user.id);
  assert.equal(account.must_change_password, 1);
  assert.equal(account.is_active, 1);
  assert.equal(account.totp_enabled, 0);
  assert.equal(account.totp_secret, null);
  const [, rounds, salt, hash] = account.password_hash.split('$');
  assert.equal(hash, pbkdf2Sync(PASSWORD, Buffer.from(salt, 'hex'), Number(rounds), 32, 'sha256').toString('hex'));
  const audit = f.sql.prepare('SELECT * FROM audit_log').get();
  assert.equal(audit.user_id, ADMIN.id);
  assert.equal(audit.entity_id, result.user.id);
  assertNoCredentials(audit);
  const receipt = f.sql.prepare('SELECT * FROM portal_user_creation_requests').get();
  assert.equal(receipt.actor_id, ADMIN.id);
  assert.equal(receipt.user_id, result.user.id);
  assertNoCredentials(receipt);
  assertNoCredentials(result);
  const recovered = await getUserCreationReceipt(f.env, ADMIN, value.requestId);
  assert.equal(recovered.user.id, result.user.id);
  assertNoCredentials(recovered);
  f.sql.exec(f.schema);
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 }, 'the additive migration can be safely reapplied');
});

test('sales two-factor setup follows the current source setting', async t => {
  const f = fixture(t);
  const optional = await f.create(input({ role: 'sales' }));
  assert.equal(optional.security.mustEnrolTotp, false);
  f.sql.prepare("UPDATE settings SET value='1' WHERE key='require_2fa_sales'").run();
  const required = await f.create(input({ role: 'sales', email: 'another.sales@example.invalid' }));
  assert.equal(required.security.mustEnrolTotp, true);
});

test('existing exact, differently cased and padded email addresses never reset an account', async t => {
  const f = fixture(t);
  f.sql.prepare('INSERT INTO users(id,email,password_hash,name,role) VALUES(?,?,?,?,?)').run('existing-user', ' Existing.Person@Example.Invalid ', 'existing-password-must-not-change', 'Existing Customer', 'customer');
  const before = f.sql.prepare('SELECT * FROM users WHERE id=?').get('existing-user');
  for (const email of [' Existing.Person@Example.Invalid ', 'existing.person@example.invalid', 'EXISTING.PERSON@EXAMPLE.INVALID']) {
    await assert.rejects(f.create(input({ email })), error => error.status === 409);
    assert.deepEqual(f.sql.prepare('SELECT * FROM users WHERE id=?').get('existing-user'), before);
  }
  assert.deepEqual(f.counts(), { users: 3, audit: 0, receipts: 0 });
});

test('an exact retry or changed-password retry returns the original account without changing credentials', async t => {
  const f = fixture(t);
  const value = input();
  const first = await f.create(value);
  const saved = f.sql.prepare('SELECT * FROM users WHERE id=?').get(first.user.id);
  for (const retry of [value, { ...value, password: OTHER_PASSWORD }]) {
    const result = await f.create(retry);
    assert.equal(result.duplicate, true);
    assert.equal(result.credentialsChanged, false);
    assert.equal(result.user.id, first.user.id);
    assert.deepEqual(f.sql.prepare('SELECT * FROM users WHERE id=?').get(first.user.id), saved);
    assertNoCredentials(result);
  }
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('request receipts are actor-bound and conflicting public fields cannot reuse a UUID', async t => {
  const f = fixture(t);
  const value = input();
  const first = await f.create(value);
  await assert.rejects(f.create(value, OTHER_ADMIN), error => [404, 409].includes(error.status));
  await assert.rejects(getUserCreationReceipt(f.env, OTHER_ADMIN, value.requestId), error => error.status === 404);
  for (const change of [{ name: 'Different Name' }, { email: 'different@example.invalid' }, { role: 'admin' }]) {
    await assert.rejects(f.create({ ...value, ...change }), error => error.status === 409);
  }
  assert.equal(await getUserCreationReceipt(f.env, ADMIN, crypto.randomUUID()), null);
  assert.equal(f.sql.prepare('SELECT role FROM users WHERE id=?').get(first.user.id).role, 'staff');
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('concurrent identical requests commit only one complete account', async t => {
  const f = fixture(t);
  const value = input();
  const results = await Promise.all([f.create(value), f.create({ ...value, requestId: value.requestId.toUpperCase() })]);
  assert.equal(new Set(results.map(result => result.user.id)).size, 1);
  assert.ok(results.every(result => result.requestId === value.requestId));
  assert.equal(results.filter(result => result.duplicate).length, 1);
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('concurrent different account details cannot create two users with one request UUID', async t => {
  const f = fixture(t);
  const value = input();
  const results = await Promise.allSettled([f.create(value), f.create({ ...value, email: 'different.staff@example.invalid' })]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('concurrent different requests for one normalized email have one winner and no orphan rows', async t => {
  const f = fixture(t);
  const results = await Promise.allSettled([f.create(input()), f.create(input({ email: 'NEW.STAFF@EXAMPLE.INVALID' }))]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const failed = results.find(result => result.status === 'rejected');
  assert.equal(failed.reason.status, 409);
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('an audit or receipt insertion failure rolls the entire creation back', async t => {
  for (const failure of ['failAudit', 'failReceipt']) {
    await t.test(failure, async t => {
      const f = fixture(t);
      const value = input();
      f.state[failure] = true;
      await assert.rejects(f.create(value), error => {
        assert.equal(error.status, 503);
        assert.doesNotMatch(error.message, /private-.*-fixture/);
        return true;
      });
      assert.deepEqual(f.counts(), { users: 2, audit: 0, receipts: 0 });
      f.state[failure] = false;
      assert.equal((await f.create(value)).ok, true);
      assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
    });
  }
});

test('lost acknowledgments recover a durable receipt and unavailable recovery remains explicitly uncertain', async t => {
  const f = fixture(t);
  f.state.loseAcknowledgment = true;
  const recovered = await f.create(input());
  assert.equal(recovered.duplicate, true);
  const second = input({ email: 'second.staff@example.invalid' });
  f.state.loseAcknowledgment = true;
  f.state.blockReceiptAfterCommit = true;
  await assert.rejects(f.create(second), error => {
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /private-.*-fixture/);
    return true;
  });
  assert.deepEqual(f.counts(), { users: 4, audit: 2, receipts: 2 });
  f.state.blockReceiptReads = false;
  const lookup = await getUserCreationReceipt(f.env, ADMIN, second.requestId);
  assert.ok(lookup.user.id);
  assert.equal((await f.create(second)).user.id, lookup.user.id);
  assert.deepEqual(f.counts(), { users: 4, audit: 2, receipts: 2 });
});

test('individual administrator revocation before the batch prevents account creation', async t => {
  const f = fixture(t);
  await assert.rejects(f.create(input(), ADMIN, async () => {
    f.sql.prepare("UPDATE users SET role='sales' WHERE id=?").run(ADMIN.id);
    return ADMIN;
  }), error => error.status === 403);
  assert.deepEqual(f.counts(), { users: 2, audit: 0, receipts: 0 });
});

test('shared-key administrators require a fresh valid session without a synthetic source user row', async t => {
  const f = fixture(t);
  const shared = { id: 'shared-admin-fixture', name: 'Shared Admin', email: 'break-glass@local', role: 'admin', is_active: 1 };
  let verified = 0;
  const result = await f.create(input(), shared, async () => { verified++; return shared; });
  assert.equal(result.ok, true);
  assert.ok(verified >= 1);
  assert.equal(f.sql.prepare('SELECT id FROM users WHERE id=?').get(shared.id), undefined);
  await assert.rejects(f.create(input({ email: 'unverified@example.invalid' }), shared, async () => null), error => [401, 403].includes(error.status));
  assert.deepEqual(f.counts(), { users: 3, audit: 1, receipts: 1 });
});

test('receipt reads project only safe fields and reject damaged saved receipts', async t => {
  const f = fixture(t);
  const value = input();
  await f.create(value);
  const stored = f.sql.prepare('SELECT receipt_json FROM portal_user_creation_requests WHERE request_id=?').get(value.requestId);
  const receipt = JSON.parse(stored.receipt_json);
  receipt.password = PASSWORD;
  receipt.user.password_hash = 'pbkdf2v2$injected-private-fixture';
  receipt.security.setupUrl = 'https://untrusted.example.invalid';
  f.sql.prepare('UPDATE portal_user_creation_requests SET receipt_json=? WHERE request_id=?').run(JSON.stringify(receipt), value.requestId);
  const safe = await getUserCreationReceipt(f.env, ADMIN, value.requestId);
  assertNoCredentials(safe);
  assert.equal(new URL(safe.security.setupUrl).origin, 'https://auapw-staging.jolly-poetry-b8b3.workers.dev');
  f.sql.prepare('UPDATE portal_user_creation_requests SET receipt_json=? WHERE request_id=?').run('[]', value.requestId);
  await assert.rejects(getUserCreationReceipt(f.env, ADMIN, value.requestId), error => error.status === 503);
});

test('forged source fields, unsupported roles and missing identity storage fail without a write', async t => {
  const f = fixture(t);
  for (const change of [{ id: 'caller-selected' }, { is_active: 0 }, { must_change_password: 0 }, { password_hash: 'injected' }, { role: 'customer' }, { role: 'toString' }, { email: 'invalid' }, { password: 'short' }]) {
    await assert.rejects(f.create(input(change)), error => error.status === 400);
  }
  await assert.rejects(createTeamUser({}, ADMIN, input(), { verifySession: async () => ADMIN }), error => error.status === 503);
  assert.deepEqual(f.counts(), { users: 2, audit: 0, receipts: 0 });
});
