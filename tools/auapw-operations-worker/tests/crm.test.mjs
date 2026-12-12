import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { getCrmWorkspace, getCommunicationSettings, saveCommunicationSettings, mutateCrmFollowup, getCrmRequest } from '../src/crm.js';

const SALES = { id: 'sales-fixture', name: 'Fixture Sales', role: 'sales', is_active: 1 };
const OTHER = { id: 'other-fixture', name: 'Fixture Staff', role: 'staff', is_active: 1 };
const MANAGER = { id: 'manager-fixture', name: 'Fixture Manager', role: 'manager', is_active: 1 };
const NOW = '2026-11-15T12:00:00.000Z';
const PREFERENCES = { emailClient: 'gmail', displayName: 'Fixture Sales', signature: 'Thank you,\nFixture Sales', justcallEmail: 'agent@example.invalid', justcallLine: 'Sales line' };
const settingsInput = changes => ({ requestId: crypto.randomUUID(), expectedRevision: 0, preferences: { ...PREFERENCES }, ...changes });
const taskInput = changes => ({ action: 'create', requestId: crypto.randomUUID(), module: 'leads', recordId: 'lead-fixture', kind: 'call', title: 'Confirm part fitment', note: 'Internal follow-up only', dueAt: '2026-11-16T10:00:00.000Z', ...changes });

function fixture(t) {
  const source = new DatabaseSync(':memory:'), ops = new DatabaseSync(':memory:');
  t.after(() => { source.close(); ops.close(); });
  source.exec("CREATE TABLE parts_requests(id TEXT PRIMARY KEY); CREATE TABLE orders(id TEXT PRIMARY KEY); INSERT INTO parts_requests VALUES('lead-fixture'),('other-lead'); INSERT INTO orders VALUES('order-fixture');");
  for (const file of ['schema.sql','manual-records-schema.sql','crm-schema.sql','crm-activity-schema.sql','crm-justcall-schema.sql']) ops.exec(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const calls = [], state = { beforeBatch: null, afterRead: null, failAudit: false, failReceipt: false, loseAcknowledgment: false, blockReceipts: false, blockAfterCommit: false };
  const bind = (db, name) => ({
    prepare(query) {
      const bound = values => {
        const record = () => {
          calls.push({ name, query, values });
          if (name === 'READ' && !/^SELECT\b/.test(query)) throw new Error('Source writes are forbidden');
          if (state.blockReceipts && /SELECT[\s\S]*FROM ops_crm_requests/.test(query)) throw new Error('Fixture receipt unavailable');
        };
        const run = () => {
          record();
          if (state.failAudit && /INSERT INTO events\b/.test(query)) throw new Error('Fixture audit unavailable');
          if (state.failReceipt && /INSERT INTO ops_crm_requests\b/.test(query)) throw new Error('Fixture receipt unavailable');
          return { success: true, meta: { changes: db.prepare(query).run(...values).changes } };
        };
        return { bind: (...params) => bound(params), async first() { record(); const value = db.prepare(query).get(...values) || null; state.afterRead?.(name, query); return value; }, async all() { record(); const results = db.prepare(query).all(...values); state.afterRead?.(name, query); return { results }; }, async run() { return run(); }, _run: run };
      };
      return bound([]);
    },
    async batch(statements) {
      assert.equal(name, 'OPS');
      if (state.beforeBatch) { const callback = state.beforeBatch; state.beforeBatch = null; await callback(); }
      db.exec('BEGIN IMMEDIATE'); let results;
      try { results = statements.map(statement => statement._run()); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
      if (state.blockAfterCommit) state.blockReceipts = true;
      if (state.loseAcknowledgment) { state.loseAcknowledgment = false; throw new Error('Fixture lost acknowledgement'); }
      return results;
    },
  });
  const env = { READ: bind(source, 'READ'), OPS: bind(ops, 'OPS') };
  const assign = (module, id, actorId) => ops.prepare("INSERT INTO record_state(module,record_id,assigned_to,assigned_name,status) VALUES(?,?,?,'Fixture','unreviewed') ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to,updated_at='2026-11-15T12:00:01.000Z'").run(module, id, actorId);
  assign('leads', 'lead-fixture', SALES.id); assign('leads', 'other-lead', OTHER.id); assign('orders', 'order-fixture', SALES.id);
  const manual = (module = 'orders', owner = SALES.id) => {
    const id = `manual-${module === 'orders' ? 'order' : 'lead'}:${crypto.randomUUID()}`;
    const record = { id, origin: 'manual', status: 'new', ...(module === 'orders' ? { payment_status: 'unpaid' } : {}) };
    ops.prepare('INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,items_json,receipt_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, module, crypto.randomUUID(), MANAGER.id, 'Fixture', MANAGER.role, 'a'.repeat(64), JSON.stringify(record), '[]', '{}', NOW, NOW);
    assign(module, id, owner); return id;
  };
  const counts = () => Object.fromEntries(['ops_crm_followups','ops_communication_preferences','ops_crm_requests','events'].map(table => [table, ops.prepare(`SELECT count(*) AS n FROM ${table}`).get().n]));
  const create = (input = taskInput(), user = SALES, options) => mutateCrmFollowup(env, user, input, options);
  const saveSettings = (input = settingsInput(), user = SALES, options) => saveCommunicationSettings(env, user, input, options);
  return { source, ops, env, calls, state, assign, manual, counts, create, saveSettings };
}

test('inactive/customer accounts are rejected before personal settings or task storage is read', async t => {
  const f = fixture(t);
  for (const user of [null, { ...SALES, role: 'customer' }, { ...SALES, role: 'constructor' }, { ...SALES, is_active: false }]) {
    for (const action of [() => getCommunicationSettings(f.env, user), () => f.saveSettings(settingsInput(), user), () => f.create(taskInput(), user), () => getCrmWorkspace(f.env, user), () => getCrmRequest(f.env, user, crypto.randomUUID())]) await assert.rejects(action(), error => error.crm === true && [401, 403].includes(error.status));
  }
  assert.equal(f.calls.length, 0);
});

test('communication preferences are personal, versioned and disclose only app readiness, not nonexistent API connections', async t => {
  const f = fixture(t), defaults = await getCommunicationSettings(f.env, SALES);
  assert.equal(defaults.revision, 0); assert.equal(defaults.preferences.emailClient, 'system');
  const saved = await f.saveSettings();
  assert.equal(saved.settings.revision, 1); assert.deepEqual(saved.currentSettings, saved.settings);
  assert.equal(saved.settings.connections.justcall.dialerReady, true); assert.equal(saved.settings.connections.justcall.apiConnected, false);
  assert.equal(saved.settings.connections.email.composeReady, true); assert.equal(saved.settings.connections.email.inboxConnected, false);
  assert.equal(saved.settings.canManageTeam, false);
  assert.equal(saved.settings.officialLinks.justcallDialer, 'https://app.justcall.io/dialer');
  assert.equal((await getCommunicationSettings(f.env, OTHER)).revision, 0);
  assert.ok(f.calls.every(call => call.name === 'OPS'));
  assert.deepEqual(f.counts(), { ops_crm_followups: 0, ops_communication_preferences: 1, ops_crm_requests: 1, events: 1 });
});

test('credential fields, foreign-user fields and malformed personal preferences are rejected', async t => {
  const f = fixture(t);
  for (const extra of [{ password: 'do-not-save' }, { apiKey: 'do-not-save' }, { userId: OTHER.id }]) await assert.rejects(f.saveSettings(settingsInput(extra)), error => error.status === 400);
  for (const changes of [{ password: 'do-not-save' }, { emailClient: 'smtp' }, { justcallEmail: 'not-an-email' }, { displayName: 'x'.repeat(121) }, { signature: 'x'.repeat(2001) }, { justcallLine: 'x'.repeat(81) }, { signature: null }]) await assert.rejects(f.saveSettings(settingsInput({ preferences: { ...PREFERENCES, ...changes } })), error => error.status === 400);
  const missing = { ...PREFERENCES }; delete missing.justcallLine;
  await assert.rejects(f.saveSettings(settingsInput({ preferences: missing })), error => error.status === 400);
  assert.equal(f.counts().ops_communication_preferences, 0);
});

test('settings receipts are actor/payload bound and preserve the original revision beside newer current preferences', async t => {
  const f = fixture(t), original = settingsInput();
  const first = await f.saveSettings(original);
  await f.saveSettings(settingsInput({ expectedRevision: 1, preferences: { ...PREFERENCES, emailClient: 'outlook' } }));
  const replay = await f.saveSettings(original);
  assert.equal(replay.duplicate, true); assert.deepEqual(replay.settings, first.settings);
  assert.equal(replay.currentSettings.revision, 2); assert.equal(replay.currentSettings.preferences.emailClient, 'outlook');
  await assert.rejects(f.saveSettings({ ...original, preferences: { ...PREFERENCES, signature: 'Changed' } }), error => error.code === 'CRM_REQUEST_CONFLICT');
  await assert.rejects(getCrmRequest(f.env, OTHER, original.requestId), error => error.code === 'CRM_REQUEST_NOT_FOUND');
  const receipt = await getCrmRequest(f.env, SALES, original.requestId);
  assert.equal(receipt.settings.revision, 1); assert.equal(receipt.currentSettings.revision, 2);
});

test('follow-ups bind to an actual source/manual record with current assignment for limited staff', async t => {
  const f = fixture(t), manualId = f.manual();
  const source = await f.create();
  const manual = await f.create(taskInput({ module: 'orders', recordId: manualId, kind: 'email', title: 'Review customer email draft' }));
  assert.equal(source.followup.module, 'leads'); assert.equal(source.followup.status, 'open'); assert.equal(source.followup.revision, 1);
  assert.equal(manual.followup.recordId, manualId);
  await assert.rejects(f.create(taskInput({ recordId: 'other-lead' })), error => error.code === 'CRM_RECORD_FORBIDDEN');
  await assert.rejects(f.create(taskInput({ module: 'orders', recordId: manualId }), OTHER), error => error.code === 'CRM_RECORD_FORBIDDEN');
  await assert.rejects(f.create(taskInput({ recordId: 'missing' }), MANAGER), error => error.code === 'CRM_RECORD_NOT_FOUND');
  await assert.rejects(f.create(taskInput({ module: 'leads', recordId: manualId }), MANAGER), error => error.status === 400);
  const manager = await f.create(taskInput({ recordId: 'other-lead' }), MANAGER);
  assert.equal(manager.followup.recordId, 'other-lead');
  assert.ok(f.calls.filter(call => call.name === 'READ').every(call => /^SELECT id FROM (orders|parts_requests) WHERE id=\?$/.test(call.query)));
});

test('dates validate real calendars and timezones, normalize IST to UTC, and permit overdue work', async t => {
  const f = fixture(t);
  for (const dueAt of ['2026-02-30T10:00:00Z', '2026-11-15', '2026-11-15T10:00:00', '2026-11-15T25:00:00Z', '2026-11-15T10:00:00+15:00', '2026-11-15T10:00:00+14:30']) await assert.rejects(f.create(taskInput({ dueAt })), error => error.status === 400);
  const saved = await f.create(taskInput({ dueAt: '2026-11-15T10:00:00+05:30' }));
  assert.equal(saved.followup.dueAt, '2026-11-15T04:30:00.000Z');
  const workspace = await getCrmWorkspace(f.env, SALES, { now: NOW });
  assert.equal(workspace.followups.rows[0].overdue, true);
  const completed = await f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, status: 'completed' });
  assert.equal(completed.followup.overdue, false);
});

test('field limits and immutable record bindings are enforced without accepting user-supplied ownership', async t => {
  const f = fixture(t);
  for (const changes of [{ title: '' }, { title: 'x'.repeat(161) }, { note: 'x'.repeat(2001) }, { kind: 'send_now' }, { ownerId: OTHER.id }, { status: 'completed' }, { expectedRevision: 1 }]) await assert.rejects(f.create(taskInput(changes)), error => error.status === 400);
  const saved = await f.create();
  await assert.rejects(f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, recordId: 'other-lead', status: 'completed' }), error => error.status === 400);
  await assert.rejects(f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1 }), error => error.status === 400);
  const changed = await f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, title: 'Updated factual title' });
  assert.equal(changed.followup.title, 'Updated factual title'); assert.equal(changed.followup.note, saved.followup.note);
  assert.equal(changed.followup.module, saved.followup.module); assert.equal(changed.followup.recordId, saved.followup.recordId);
});

test('follow-ups transfer with current record ownership; former owners cannot list, edit or recover old receipts', async t => {
  const f = fixture(t), input = taskInput(), saved = await f.create(input);
  f.assign('leads', 'lead-fixture', OTHER.id);
  assert.equal((await getCrmWorkspace(f.env, SALES, { now: NOW })).followups.total, 0);
  await assert.rejects(f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, status: 'completed' }), error => error.code === 'CRM_RECORD_FORBIDDEN');
  await assert.rejects(getCrmRequest(f.env, SALES, input.requestId), error => error.code === 'CRM_RECORD_FORBIDDEN');
  await assert.rejects(f.create(input), error => error.code === 'CRM_RECORD_FORBIDDEN');
  const current = await getCrmWorkspace(f.env, OTHER, { now: NOW }); assert.equal(current.followups.rows[0].id, saved.followup.id);
  const changed = await f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, status: 'completed' }, OTHER);
  assert.equal(changed.followup.revision, 2); assert.equal(changed.followup.status, 'completed');
});

test('assignment and revision races are checked inside the atomic follow-up transaction', async t => {
  const f = fixture(t);
  f.state.beforeBatch = () => f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(f.create(), error => error.code === 'CRM_REVISION_CONFLICT');
  assert.equal(f.counts().ops_crm_followups, 0); assert.equal(f.counts().events, 0);
  f.assign('leads', 'lead-fixture', SALES.id);
  const saved = await f.create();
  f.state.beforeBatch = () => f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, status: 'completed' });
  await assert.rejects(f.create({ action: 'update', requestId: crypto.randomUUID(), id: saved.followup.id, expectedRevision: 1, status: 'cancelled' }), error => error.code === 'CRM_REVISION_CONFLICT');
  assert.equal(f.ops.prepare('SELECT status FROM ops_crm_followups WHERE id=?').get(saved.followup.id).status, 'completed');
  assert.equal(f.counts().events, 2);
});

test('same-reference concurrent calls create one task or personal setting revision with one receipt/audit', async t => {
  const f = fixture(t), task = taskInput(), settings = settingsInput();
  const taskReplies = await Promise.all([f.create(task), f.create(task)]);
  assert.equal(taskReplies[0].followup.id, taskReplies[1].followup.id);
  const settingsReplies = await Promise.all([f.saveSettings(settings), f.saveSettings(settings)]);
  assert.equal(settingsReplies[0].settings.revision, 1); assert.equal(settingsReplies[1].settings.revision, 1);
  assert.deepEqual(f.counts(), { ops_crm_followups: 1, ops_communication_preferences: 1, ops_crm_requests: 2, events: 2 });
});

test('audit/receipt failure rolls back tasks and preferences; lost responses recover through immutable receipts', async t => {
  const f = fixture(t);
  for (const flag of ['failAudit','failReceipt']) {
    f.state[flag] = true;
    await assert.rejects(f.create(), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
    await assert.rejects(f.saveSettings(), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
    assert.deepEqual(f.counts(), { ops_crm_followups: 0, ops_communication_preferences: 0, ops_crm_requests: 0, events: 0 });
    f.state[flag] = false;
  }
  f.state.loseAcknowledgment = true; const task = taskInput(), recovered = await f.create(task);
  assert.equal(recovered.duplicate, true); assert.equal(recovered.requestId, task.requestId);
  f.state.blockAfterCommit = true; const settings = settingsInput();
  await assert.rejects(f.saveSettings(settings), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
  const before = f.counts(); f.state.blockReceipts = false; f.state.blockAfterCommit = false;
  assert.equal((await getCrmRequest(f.env, SALES, settings.requestId)).settings.revision, 1);
  assert.deepEqual(f.counts(), before);
});

test('latest-session validation blocks sign-out, account changes and manager downgrades before mutations', async t => {
  const f = fixture(t);
  for (const current of [null, OTHER, { ...SALES, is_active: 0 }]) {
    await assert.rejects(f.create(taskInput(), SALES, { verifySession: async () => current }), error => [401,403].includes(error.status));
    await assert.rejects(f.saveSettings(settingsInput(), SALES, { verifySession: async () => current }), error => [401,403].includes(error.status));
  }
  await assert.rejects(f.create(taskInput({ recordId: 'other-lead' }), MANAGER, { verifySession: async () => ({ ...MANAGER, role: 'sales' }) }), error => error.code === 'SESSION_CHANGED');
  assert.deepEqual(f.counts(), { ops_crm_followups: 0, ops_communication_preferences: 0, ops_crm_requests: 0, events: 0 });
});

test('due-date filters include upcoming work this month and status/pagination remain scoped to current assignment', async t => {
  const f = fixture(t);
  await f.create(taskInput({ dueAt: '2026-10-31T18:29:59.999Z', title: 'Prior month due' }));
  await f.create(taskInput({ dueAt: '2026-10-31T18:30:00.000Z', title: 'First current month' }));
  await f.create(taskInput({ dueAt: '2026-11-29T10:00:00.000Z', title: 'Upcoming current month' }));
  await f.create(taskInput({ dueAt: '2026-11-30T18:30:00.000Z', title: 'Next month due' }));
  await f.create(taskInput({ recordId: 'other-lead', title: 'Other owner private task' }), MANAGER);
  const current = await getCrmWorkspace(f.env, SALES, { period: 'this_month', now: NOW });
  assert.equal(current.followups.total, 2); assert.equal(current.followups.rows[1].title, 'Upcoming current month');
  assert.equal(current.period.to, '2026-11-30T18:30:00.000Z'); assert.equal(current.period.dateField, 'due_at');
  const previous = await getCrmWorkspace(f.env, SALES, { period: 'last_month', now: NOW }); assert.equal(previous.followups.total, 1);
  assert.doesNotMatch(JSON.stringify(current), /Other owner private task/);
  assert.equal((await getCrmWorkspace(f.env, MANAGER, { now: NOW })).followups.total, 5);
  assert.equal((await getCrmWorkspace(f.env, SALES, { page: 2, now: NOW })).followups.rows.length, 0);
});

test('workspace rows fail closed if they are reassigned after selection but before response', async t => {
  const f = fixture(t); await f.create();
  f.state.afterRead = (_name, query) => { if (query.includes('ORDER BY f.due_at ASC')) { f.state.afterRead = null; f.assign('leads', 'lead-fixture', OTHER.id); } };
  await assert.rejects(getCrmWorkspace(f.env, SALES, { now: NOW }), error => error.code === 'CRM_SCOPE_CHANGED' && error.status === 409);
});

test('receipt access is rechecked after a delayed source lookup loses the current assignment', async t => {
  const f = fixture(t), input = taskInput(); await f.create(input);
  f.state.afterRead = (name, query) => { if (name === 'READ' && query.includes('FROM parts_requests')) { f.state.afterRead = null; f.assign('leads', 'lead-fixture', OTHER.id); } };
  await assert.rejects(getCrmRequest(f.env, SALES, input.requestId), error => error.code === 'CRM_RECORD_FORBIDDEN');
});

test('settings receipts cannot return unsupported credential properties from corrupt storage', async t => {
  const f = fixture(t), input = settingsInput(), saved = await f.saveSettings(input);
  const receipt = { requestId: input.requestId, settings: { ...saved.settings, preferences: { ...PREFERENCES, apiKey: 'must-not-return' } } };
  f.ops.prepare('UPDATE ops_crm_requests SET receipt_json=? WHERE request_id=?').run(JSON.stringify(receipt), input.requestId);
  await assert.rejects(getCrmRequest(f.env, SALES, input.requestId), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
});

test('missing CRM tables and corrupt preferences are unavailable, not successful empty configurations', async t => {
  const f = fixture(t); await f.saveSettings();
  f.ops.prepare('UPDATE ops_communication_preferences SET preferences_json=? WHERE user_id=?').run(JSON.stringify({ ...PREFERENCES, apiKey: 'must-not-display' }), SALES.id);
  await assert.rejects(getCommunicationSettings(f.env, SALES), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
  f.ops.exec('DELETE FROM ops_communication_preferences; DROP TABLE ops_crm_followups');
  await assert.rejects(getCrmWorkspace(f.env, SALES), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
  f.ops.exec('DROP TABLE ops_communication_preferences');
  await assert.rejects(getCommunicationSettings(f.env, SALES), error => error.code === 'CRM_STORAGE_UNAVAILABLE');
});
