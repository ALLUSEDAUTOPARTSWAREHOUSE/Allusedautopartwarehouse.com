import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { getCommunicationSettings } from '../src/crm.js';
import { getCrmRecordActivity } from '../src/crm-activity.js';
import { justcallNumber, justcallConfigured, justcallCall, syncRecordJustcall } from '../src/crm-justcall.js';

const SALES = { id: 'sales-fixture', name: 'Fixture Sales', role: 'sales', is_active: 1 };
const OTHER = { id: 'other-fixture', name: 'Fixture Staff', role: 'staff', is_active: 1 };
const MANAGER = { id: 'manager-fixture', name: 'Fixture Manager', role: 'manager', is_active: 1 };
const SECRETS = { JUSTCALL_API_KEY: 'fixture-key', JUSTCALL_API_SECRET: 'fixture-secret' };
const NOW = Date.parse('2026-11-15T12:00:00.000Z');

// Same in-memory D1 stand-in as crm-activity.test.mjs.
function fixture(t, { schema = true, secrets = SECRETS } = {}) {
  const source = new DatabaseSync(':memory:'), ops = new DatabaseSync(':memory:');
  t.after(() => { source.close(); ops.close(); });
  source.exec("CREATE TABLE parts_requests(id TEXT PRIMARY KEY, phone TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY, phone TEXT); INSERT INTO parts_requests VALUES('lead-fixture','(555) 010-1234'),('other-lead','555-010-9999'),('no-phone',NULL); INSERT INTO orders VALUES('order-fixture','+1 555 010 1234');");
  const files = ['schema.sql','manual-records-schema.sql','crm-schema.sql','crm-activity-schema.sql', ...(schema ? ['crm-justcall-schema.sql'] : [])];
  for (const file of files) ops.exec(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const state = { beforeBatch: null, batches: [], afterRead: null };
  const bind = (db, name) => ({
    prepare(query) {
      const bound = values => {
        const run = () => {
          if (name === 'READ') throw new Error('Source writes are forbidden');
          return { success: true, meta: { changes: db.prepare(query).run(...values).changes } };
        };
        return { bind: (...params) => bound(params), async first() { return db.prepare(query).get(...values) || null; }, async all() { const results = db.prepare(query).all(...values); state.afterRead?.(query); return { results }; }, async run() { return run(); }, _run: run };
      };
      return bound([]);
    },
    async batch(statements) {
      assert.equal(name, 'OPS');
      state.batches.push(statements.length);
      if (state.beforeBatch) { const callback = state.beforeBatch; state.beforeBatch = null; await callback(); }
      db.exec('BEGIN IMMEDIATE'); let results;
      try { results = statements.map(statement => statement._run()); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
      return results;
    },
  });
  const env = { READ: bind(source, 'READ'), OPS: bind(ops, 'OPS'), ...secrets };
  const assign = (module, id, actorId) => ops.prepare("INSERT INTO record_state(module,record_id,assigned_to,assigned_name,status) VALUES(?,?,?,'Fixture','unreviewed') ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to").run(module, id, actorId);
  assign('leads', 'lead-fixture', SALES.id); assign('leads', 'other-lead', OTHER.id); assign('leads', 'no-phone', SALES.id); assign('orders', 'order-fixture', SALES.id);
  const count = table => ops.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  return { ops, env, state, assign, count };
}

const apiCall = (id, number = '15550101234', changes = {}) => ({
  id, contact_number: number, agent_name: 'Agent One', agent_email: 'AGENT@example.invalid', justcall_number: '+1 555 010 0000',
  call_date: '2026-11-14', call_time: '09:30:00', call_info: { direction: 'Outgoing', type: 'Answered', disposition: 'Interested', notes: 'private note', recording: 'https://example.invalid/r.mp3' },
  call_duration: { total_duration: 125 }, ...changes,
});
function responder(pages, requests = []) {
  return async (url, init) => {
    requests.push({ url, init });
    const page = pages.shift();
    if (page instanceof Error) throw page;
    if (typeof page === 'number') return new Response('{}', { status: page, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}
const sync = (f, input = { module: 'leads', recordId: 'lead-fixture' }, user = SALES, options = {}) => syncRecordJustcall(f.env, user, input, { now: NOW, ...options });

test('phone numbers normalise to JustCall country-code digits', () => {
  assert.equal(justcallNumber('(555) 010-1234'), '15550101234');
  assert.equal(justcallNumber('+44 20 7946 0958'), '442079460958');
  assert.equal(justcallNumber(15550101234), '15550101234');
  for (const value of ['', '12345', '0044207946095', '1'.repeat(16), null, undefined, {}]) assert.equal(justcallNumber(value), null);
  assert.equal(justcallConfigured(SECRETS), true);
  for (const env of [{}, { JUSTCALL_API_KEY: 'k' }, { JUSTCALL_API_KEY: 'k', JUSTCALL_API_SECRET: ' ' }, { JUSTCALL_API_KEY: 'k\n', JUSTCALL_API_SECRET: 's' }, null]) assert.equal(justcallConfigured(env), false);
});

test('a JustCall call keeps only what the portal stores', () => {
  const call = justcallCall(apiCall(9001));
  assert.deepEqual(call, { id: '9001', contactNumber: '15550101234', direction: 'outgoing', callType: 'Answered', disposition: 'Interested', agentName: 'Agent One', agentEmail: 'agent@example.invalid', lineNumber: '+1 555 010 0000', calledAt: '2026-11-14T09:30:00.000Z', durationSeconds: 125 });
  assert.equal(JSON.stringify(call).includes('private note'), false);
  assert.equal(JSON.stringify(call).includes('recording'), false);
  assert.throws(() => justcallCall({ contact_number: '15550101234' }), error => error.code === 'JUSTCALL_UNAVAILABLE');
});

test('sync saves matching calls, skips other numbers, audits, and updates in place on a second sync', async t => {
  const f = fixture(t), requests = [];
  const first = await sync(f, undefined, SALES, { fetcher: responder([{ data: [apiCall(9002), apiCall(9001), apiCall(9003, '15550109999')], next_page_link: null }], requests) });
  assert.equal(requests.length, 1);
  const url = new URL(requests[0].url);
  assert.equal(url.origin + url.pathname, 'https://api.justcall.io/v2.1/calls');
  assert.equal(url.searchParams.get('contact_number'), '15550101234');
  assert.equal(url.searchParams.get('per_page'), '100');
  assert.equal(requests[0].init.headers.Authorization, 'fixture-key:fixture-secret');
  assert.equal(requests[0].init.method, 'GET');
  assert.equal(requests[0].init.redirect, 'error');
  assert.deepEqual({ received: first.received, saved: first.saved, added: first.added, unmatched: first.unmatched, complete: first.complete, number: first.number }, { received: 3, saved: 2, added: 2, unmatched: 1, complete: true, number: '15550101234' });
  assert.deepEqual(first.justcall.calls.map(row => row.id), ['9002', '9001']);
  assert.equal(first.justcall.configured, true); assert.equal(first.justcall.available, true);
  assert.equal(first.justcall.lastSyncedAt, '2026-11-15T12:00:00.000Z');
  const event = f.ops.prepare("SELECT actor_id,action,module,record_id,outcome,detail FROM events WHERE action='crm_justcall_synced'").get();
  assert.equal(event.actor_id, SALES.id); assert.equal(event.outcome, 'synced'); assert.match(event.detail, /2 call\(s\) matched/);
  assert.deepEqual(f.state.batches, [2]);

  const second = await sync(f, undefined, SALES, { now: NOW + 60_000, fetcher: responder([{ data: [apiCall(9001, '15550101234', { call_duration: { total_duration: 200 } })], next_page_link: null }]) });
  assert.equal(second.added, 0); assert.equal(second.saved, 1);
  assert.equal(f.count('ops_crm_justcall_calls'), 2);
  assert.equal(f.ops.prepare("SELECT duration_seconds FROM ops_crm_justcall_calls WHERE call_id='9001'").get().duration_seconds, 200);
  assert.equal(f.ops.prepare("SELECT first_synced_at FROM ops_crm_justcall_calls WHERE call_id='9001'").get().first_synced_at, '2026-11-15T12:00:00.000Z');

  const activity = await getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture');
  assert.deepEqual(activity.justcall.calls.map(row => row.id), ['9002', '9001']);
  assert.equal(JSON.stringify(activity.justcall).includes('private note'), false);
});

test('pagination follows only same-endpoint links, and an unsafe link marks the sync incomplete', async t => {
  const f = fixture(t), requests = [];
  const next = 'https://api.justcall.io/v2.1/calls?page=2&per_page=100&last_call_id_fetched=9001';
  const result = await sync(f, undefined, SALES, { fetcher: responder([{ data: [apiCall(9002)], next_page_link: next }, { data: [apiCall(9001)], next_page_link: null }], requests) });
  assert.equal(requests.length, 2); assert.equal(result.saved, 2); assert.equal(result.complete, true);
  assert.equal(new URL(requests[1].url).searchParams.get('last_call_id_fetched'), '9001');

  const elsewhere = [];
  const partial = await sync(f, undefined, SALES, { fetcher: responder([{ data: [apiCall(9004)], next_page_link: 'https://attacker.invalid/v2.1/calls?page=2' }], elsewhere) });
  assert.equal(elsewhere.length, 1); assert.equal(partial.complete, false);
  assert.equal(f.ops.prepare("SELECT outcome FROM events WHERE action='crm_justcall_synced' ORDER BY rowid DESC LIMIT 1").get().outcome, 'partial');

  const capped = [], third = { data: [apiCall(9005)], next_page_link: 'https://api.justcall.io/v2.1/calls?page=2' };
  const limited = await sync(f, undefined, SALES, { fetcher: responder([third, { ...third, next_page_link: 'https://api.justcall.io/v2.1/calls?page=3' }], capped) });
  assert.equal(capped.length, 2); assert.equal(limited.complete, false);
});

test('orders and manual records use their own phone numbers', async t => {
  const f = fixture(t);
  const order = await sync(f, { module: 'orders', recordId: 'order-fixture' }, SALES, { fetcher: responder([{ data: [apiCall(9101)], next_page_link: null }]) });
  assert.equal(order.saved, 1);
  const id = `manual-lead:${crypto.randomUUID()}`;
  f.ops.prepare('INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,items_json,receipt_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, 'leads', crypto.randomUUID(), MANAGER.id, 'Fixture', MANAGER.role, 'a'.repeat(64), JSON.stringify({ id, origin: 'manual', phone: '+44 20 7946 0958' }), '[]', '{}', '2026-11-15T12:00:00.000Z', '2026-11-15T12:00:00.000Z');
  f.assign('leads', id, SALES.id);
  const requests = [];
  const manual = await sync(f, { module: 'leads', recordId: id }, SALES, { fetcher: responder([{ data: [apiCall(9102, '442079460958')], next_page_link: null }], requests) });
  assert.equal(manual.saved, 1); assert.equal(new URL(requests[0].url).searchParams.get('contact_number'), '442079460958');
});

test('sync refuses without secrets, without a number, for unassigned records and for bad input, before calling JustCall', async t => {
  const f = fixture(t, { secrets: {} }), requests = [];
  const fetcher = responder([], requests);
  await assert.rejects(sync(f, undefined, SALES, { fetcher }), error => error.status === 503 && error.code === 'JUSTCALL_NOT_CONFIGURED');
  const g = fixture(t);
  await assert.rejects(sync(g, { module: 'leads', recordId: 'no-phone' }, SALES, { fetcher }), error => error.status === 409 && error.code === 'JUSTCALL_NO_NUMBER');
  await assert.rejects(sync(g, { module: 'leads', recordId: 'other-lead' }, SALES, { fetcher }), error => error.status === 403);
  await assert.rejects(sync(g, { module: 'leads', recordId: 'missing-lead' }, MANAGER, { fetcher }), error => error.status === 404);
  await assert.rejects(sync(g, { module: 'leads', recordId: 'lead-fixture', extra: 1 }, SALES, { fetcher }), error => error.status === 400);
  await assert.rejects(sync(g, { module: 'contacts', recordId: 'lead-fixture' }, SALES, { fetcher }), error => error.crm === true && error.status >= 400);
  await assert.rejects(sync(g, undefined, { ...SALES, role: 'customer' }, { fetcher }), error => [401, 403].includes(error.status));
  assert.equal(requests.length, 0);
  assert.equal(g.count('ops_crm_justcall_calls'), 0);
});

test('JustCall failures map to clear errors and save nothing', async t => {
  const f = fixture(t);
  const cases = [[429, 429, 'JUSTCALL_RATE_LIMITED'], [401, 502, 'JUSTCALL_FORBIDDEN'], [403, 502, 'JUSTCALL_FORBIDDEN'], [500, 502, 'JUSTCALL_UNAVAILABLE'], [new Error('offline'), 502, 'JUSTCALL_UNAVAILABLE'], [{ status: 'error', data: [] }, 502, 'JUSTCALL_UNAVAILABLE'], [{ results: [] }, 502, 'JUSTCALL_UNAVAILABLE']];
  for (const [page, status, code] of cases) await assert.rejects(sync(f, undefined, SALES, { fetcher: responder([page]) }), error => error.status === status && error.code === code);
  await assert.rejects(sync(f, undefined, SALES, { fetcher: async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }) }), error => error.code === 'JUSTCALL_UNAVAILABLE');
  assert.equal(f.count('ops_crm_justcall_calls'), 0);
  assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='crm_justcall_synced'").get().n, 0);
});

test('a Sales owner who loses the assignment during the sync writes nothing and sees nothing', async t => {
  const f = fixture(t);
  f.state.beforeBatch = () => f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(sync(f, undefined, SALES, { fetcher: responder([{ data: [apiCall(9201)], next_page_link: null }]) }), error => error.status === 403 || error.status === 409);
  assert.equal(f.count('ops_crm_justcall_calls'), 0);
  assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='crm_justcall_synced'").get().n, 0);
  // A manager is not bound to the assignment.
  const managed = await sync(f, undefined, MANAGER, { fetcher: responder([{ data: [apiCall(9201)], next_page_link: null }]) });
  assert.equal(managed.saved, 1);
});

test('before the migration the history reads as unavailable and sync reports missing storage', async t => {
  const f = fixture(t, { schema: false });
  const activity = await getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture');
  assert.deepEqual(activity.justcall, { configured: true, available: false, calls: [], lastSyncedAt: null });
  const requests = [];
  await assert.rejects(sync(f, undefined, SALES, { fetcher: responder([], requests) }), error => error.status === 503 && error.code === 'CRM_STORAGE_UNAVAILABLE');
  assert.equal(requests.length, 0);
});

test('communication settings report whether the call-history API is connected', async t => {
  const connected = fixture(t), missing = fixture(t, { secrets: {} });
  assert.equal((await getCommunicationSettings(connected.env, SALES)).connections.justcall.apiConnected, true);
  assert.equal((await getCommunicationSettings(missing.env, SALES)).connections.justcall.apiConnected, false);
});

test('a Sales owner who loses the assignment while activity is read does not receive JustCall calls', async t => {
  const f = fixture(t);
  await sync(f, undefined, SALES, { fetcher: responder([{ data: [apiCall(9401)], next_page_link: null }]) });
  f.state.afterRead = query => { if (/FROM ops_crm_justcall_calls/.test(query)) { f.state.afterRead = null; f.assign('leads', 'lead-fixture', OTHER.id); } };
  await assert.rejects(getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture'), error => error.status === 403);
});
