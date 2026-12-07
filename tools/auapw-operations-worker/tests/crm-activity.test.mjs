import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { mutateCrmFollowup, getCrmWorkspace } from '../src/crm.js';
import { mutateCrmActivity, getCrmRecordActivity, getCrmActivityRequest, listCrmTags, resolveSchedule, zonedToUtc } from '../src/crm-activity.js';

const SALES = { id: 'sales-fixture', name: 'Fixture Sales', role: 'sales', is_active: 1 };
const OTHER = { id: 'other-fixture', name: 'Fixture Staff', role: 'staff', is_active: 1 };
const MANAGER = { id: 'manager-fixture', name: 'Fixture Manager', role: 'manager', is_active: 1 };
const NOW = Date.parse('2026-11-15T12:00:00.000Z');
const IST = 'Asia/Kolkata', NEW_YORK = 'America/New_York';

// Same in-memory D1 stand-in as crm.test.mjs, with foreign keys on as D1 enforces them.
function fixture(t) {
  const source = new DatabaseSync(':memory:'), ops = new DatabaseSync(':memory:');
  t.after(() => { source.close(); ops.close(); });
  ops.exec('PRAGMA foreign_keys=ON');
  source.exec("CREATE TABLE parts_requests(id TEXT PRIMARY KEY); CREATE TABLE orders(id TEXT PRIMARY KEY); INSERT INTO parts_requests VALUES('lead-fixture'),('other-lead'),('second-lead'); INSERT INTO orders VALUES('order-fixture');");
  for (const file of ['schema.sql','manual-records-schema.sql','crm-schema.sql','crm-activity-schema.sql']) ops.exec(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const state = { beforeBatch: null, loseAcknowledgment: false, batches: [] };
  const bind = (db, name) => ({
    prepare(query) {
      const bound = values => {
        const run = () => {
          if (name === 'READ') throw new Error('Source writes are forbidden');
          return { success: true, meta: { changes: db.prepare(query).run(...values).changes } };
        };
        return { bind: (...params) => bound(params), async first() { return db.prepare(query).get(...values) || null; }, async all() { return { results: db.prepare(query).all(...values) }; }, async run() { return run(); }, _run: run };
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
      if (state.loseAcknowledgment) { state.loseAcknowledgment = false; throw new Error('Fixture lost acknowledgement'); }
      return results;
    },
  });
  const env = { READ: bind(source, 'READ'), OPS: bind(ops, 'OPS') };
  const assign = (module, id, actorId) => ops.prepare("INSERT INTO record_state(module,record_id,assigned_to,assigned_name,status) VALUES(?,?,?,'Fixture','unreviewed') ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to").run(module, id, actorId);
  assign('leads', 'lead-fixture', SALES.id); assign('leads', 'other-lead', OTHER.id); assign('leads', 'second-lead', SALES.id); assign('orders', 'order-fixture', SALES.id);
  const count = table => ops.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const act = (input, user = SALES, options = {}) => mutateCrmActivity(env, user, { requestId: crypto.randomUUID(), ...input }, { now: NOW, ...options });
  const tag = (label, recordId = 'lead-fixture', user = SALES, module = 'leads') => act({ action: 'tag_add', module, recordId, label }, user);
  const call = (changes = {}, user = SALES) => act({ action: 'call_log', module: 'leads', recordId: 'lead-fixture', disposition: 'answered', note: 'Discussed fitment', ...changes }, user);
  return { ops, env, state, assign, count, act, tag, call };
}

test('schedule presets resolve to UTC from an explicit timezone', () => {
  assert.equal(resolveSchedule({ preset: 'm15', timezone: IST }, NOW).dueAt, '2026-11-15T12:15:00.000Z');
  assert.equal(resolveSchedule({ preset: 'm120', timezone: NEW_YORK }, NOW).dueAt, '2026-11-15T14:00:00.000Z');
  // 12:00 UTC is 17:30 in India; tomorrow 10:00 IST is 04:30 UTC on the 16th.
  assert.equal(resolveSchedule({ preset: 'tomorrow', timezone: IST }, NOW).dueAt, '2026-11-16T04:30:00.000Z');
  // 12:00 UTC is 07:00 in New York (EST, UTC-5); tomorrow 10:00 is 15:00 UTC.
  assert.equal(resolveSchedule({ preset: 'tomorrow', timezone: NEW_YORK }, NOW).dueAt, '2026-11-16T15:00:00.000Z');
  const custom = resolveSchedule({ preset: 'custom', timezone: NEW_YORK, localDateTime: '2026-11-20T09:30' }, NOW);
  assert.deepEqual(custom, { preset: 'custom', timezone: NEW_YORK, dueAt: '2026-11-20T14:30:00.000Z' });
  assert.equal(resolveSchedule({ preset: 'custom', timezone: 'UTC', localDateTime: '2026-11-20T09:30' }, NOW).dueAt, '2026-11-20T09:30:00.000Z');
});

test('daylight-saving offsets are applied per date and skipped local times are refused', () => {
  assert.equal(new Date(zonedToUtc({ year: 2027, month: 7, day: 1, hour: 9, minute: 0 }, NEW_YORK)).toISOString(), '2027-07-01T13:00:00.000Z');
  assert.equal(new Date(zonedToUtc({ year: 2027, month: 1, day: 1, hour: 9, minute: 0 }, NEW_YORK)).toISOString(), '2027-01-01T14:00:00.000Z');
  assert.throws(() => zonedToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, NEW_YORK), /daylight-saving/);
});

test('schedules reject missing or unknown timezones, past custom times, impossible dates and far-future dates', () => {
  for (const bad of [
    { preset: 'm15' }, { preset: 'm15', timezone: 'Mars/Olympus' }, { preset: 'm15', timezone: '+05:30' }, { preset: 'm45', timezone: IST },
    { preset: 'custom', timezone: IST }, { preset: 'custom', timezone: IST, localDateTime: '2026-11-14T09:00' },
    { preset: 'custom', timezone: IST, localDateTime: '2026-02-30T09:00' }, { preset: 'custom', timezone: IST, localDateTime: '2028-01-01T09:00' },
    { preset: 'm15', timezone: IST, localDateTime: '2026-11-20T09:30' }, { preset: 'm15', timezone: IST, extra: true },
  ]) assert.throws(() => resolveSchedule(bad, NOW), error => error.crm === true && error.status === 400, JSON.stringify(bad));
  assert.throws(() => resolveSchedule({ preset: 'custom', timezone: IST, localDateTime: '2026-11-20T09:30' }, NOW, { allowCustom: false }), /Snooze/);
});

test('tags are created once, applied per record, filterable, removable and audited', async t => {
  const f = fixture(t);
  const first = await f.tag('Hot lead');
  assert.equal(first.duplicate, false); assert.equal(first.created, true); assert.deepEqual(first.tags.map(tag => tag.label), ['Hot lead']);
  const reused = await f.tag('  hot   LEAD ', 'second-lead');
  assert.equal(reused.created, false); assert.equal(reused.tag.id, first.tag.id); assert.equal(f.count('ops_crm_tags'), 1);
  await assert.rejects(f.tag('Hot Lead'), error => error.code === 'CRM_TAG_EXISTS' && error.status === 409);
  await assert.rejects(f.tag('<script>'), error => error.status === 400);
  await f.tag('Needs VIN');

  const tags = await listCrmTags(f.env, SALES);
  assert.deepEqual(tags.tags.map(tag => [tag.label, tag.records]), [['Hot lead', 2], ['Needs VIN', 1]]);
  assert.deepEqual((await listCrmTags(f.env, OTHER)).tags.map(tag => tag.records), [0, 0], 'limited roles count only their assigned records');

  await mutateCrmFollowup(f.env, SALES, { action: 'create', requestId: crypto.randomUUID(), module: 'leads', recordId: 'lead-fixture', kind: 'call', title: 'Tagged', note: '', dueAt: '2026-11-16T10:00:00.000Z' });
  await mutateCrmFollowup(f.env, SALES, { action: 'create', requestId: crypto.randomUUID(), module: 'orders', recordId: 'order-fixture', kind: 'task', title: 'Untagged', note: '', dueAt: '2026-11-16T10:00:00.000Z' });
  const filtered = await getCrmWorkspace(f.env, SALES, { tag: first.tag.id, now: NOW });
  assert.deepEqual(filtered.followups.rows.map(row => row.title), ['Tagged']); assert.equal(filtered.tag, first.tag.id);
  await assert.rejects(getCrmWorkspace(f.env, SALES, { tag: 'not-a-uuid' }), error => error.status === 400);

  const removed = await f.act({ action: 'tag_remove', module: 'leads', recordId: 'lead-fixture', tagId: first.tag.id });
  assert.deepEqual(removed.tags.map(tag => tag.label), ['Needs VIN']);
  await assert.rejects(f.act({ action: 'tag_remove', module: 'leads', recordId: 'lead-fixture', tagId: first.tag.id }), error => error.code === 'CRM_TAG_NOT_FOUND');
  const activity = await getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture', { now: NOW });
  assert.deepEqual(activity.tagHistory.map(row => [row.label, row.action]).sort(), [['Hot lead', 'added'], ['Hot lead', 'removed'], ['Needs VIN', 'added']]);
  assert.deepEqual(f.ops.prepare("SELECT action FROM events WHERE action LIKE 'crm_tag_%' ORDER BY action").all().map(row => row.action), ['crm_tag_added', 'crm_tag_added', 'crm_tag_added', 'crm_tag_removed']);
});

test('limited roles can only tag, log calls on or read activity for records currently assigned to them', async t => {
  const f = fixture(t);
  await assert.rejects(f.tag('Hot lead', 'other-lead'), error => error.status === 403);
  await assert.rejects(f.call({ recordId: 'other-lead' }), error => error.status === 403);
  await assert.rejects(getCrmRecordActivity(f.env, SALES, 'leads', 'other-lead'), error => error.status === 403);
  assert.equal(f.count('ops_crm_tags') + f.count('ops_crm_calls'), 0);
  assert.equal((await f.tag('Manager tag', 'other-lead', MANAGER)).tags.length, 1, 'managers work business-wide');
  await assert.rejects(f.tag('Ghost', 'missing-lead', MANAGER), error => error.status === 404);
  for (const user of [null, { ...SALES, role: 'customer' }, { ...SALES, is_active: 0 }]) await assert.rejects(f.tag('Nope', 'lead-fixture', user), error => [401, 403].includes(error.status));
});

test('an assignment change between the read and the save stops the write without partial rows', async t => {
  const f = fixture(t);
  f.state.beforeBatch = () => f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(f.tag('Hot lead'), error => error.code === 'CRM_REVISION_CONFLICT');
  assert.equal(f.count('ops_crm_tags') + f.count('ops_crm_record_tags') + f.count('ops_crm_tag_history') + f.count('ops_crm_activity_requests') + f.count('events'), 0);
  f.assign('leads', 'lead-fixture', SALES.id);
  f.state.beforeBatch = () => f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(f.call({ disposition: 'callback', callback: { preset: 'm30', timezone: IST } }), error => error.code === 'CRM_REVISION_CONFLICT');
  assert.equal(f.count('ops_crm_calls') + f.count('ops_crm_followups') + f.count('ops_crm_followup_history') + f.count('events'), 0);
});

test('call outcomes record every supported disposition with conversation notes and no customer contact', async t => {
  const f = fixture(t);
  for (const disposition of ['answered','voicemail','no_answer','interested','quote','not_interested','wrong_number','closed']) {
    const saved = await f.call({ disposition, note: `Outcome ${disposition}` });
    assert.equal(saved.call.disposition, disposition); assert.equal(saved.callback, null);
  }
  await assert.rejects(f.call({ disposition: 'callback' }), /Schedule the requested callback/);
  await assert.rejects(f.call({ disposition: 'busy' }), error => error.status === 400);
  await assert.rejects(f.call({ note: 'x'.repeat(4001) }), error => error.status === 400);
  const activity = await getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture', { now: NOW });
  assert.equal(activity.calls.length, 8); assert.equal(activity.dispositions.length, 9);
  assert.match(f.ops.prepare("SELECT detail FROM events WHERE action='crm_call_logged' LIMIT 1").get().detail, /No customer communication was sent/);
});

test('a callback disposition creates an open call follow-up in UTC with the chosen timezone in its history', async t => {
  const f = fixture(t);
  const saved = await f.call({ disposition: 'callback', note: 'Customer asked for a call after work', callback: { preset: 'custom', timezone: NEW_YORK, localDateTime: '2026-11-16T18:00' } });
  assert.equal(saved.callback.dueAt, '2026-11-16T23:00:00.000Z'); assert.equal(saved.callback.kind, 'call'); assert.equal(saved.callback.status, 'open');
  assert.equal(saved.call.callbackId, saved.callback.id); assert.equal(saved.currentFollowup.id, saved.callback.id);
  const history = f.ops.prepare('SELECT action,to_due_at,timezone,revision FROM ops_crm_followup_history WHERE followup_id=?').all(saved.callback.id);
  assert.deepEqual(history.map(row => ({ ...row })), [{ action: 'created', to_due_at: '2026-11-16T23:00:00.000Z', timezone: NEW_YORK, revision: 1 }]);
  const optional = await f.call({ disposition: 'no_answer', callback: { preset: 'm60', timezone: IST } });
  assert.equal(optional.callback.dueAt, '2026-11-15T13:00:00.000Z');
  const workspace = await getCrmWorkspace(f.env, SALES, { now: NOW });
  assert.equal(workspace.followups.total, 2);
});

test('snooze and reschedule move only open follow-ups, bump the revision and keep a history', async t => {
  const f = fixture(t);
  const { callback } = await f.call({ disposition: 'callback', callback: { preset: 'm15', timezone: IST } });
  const snoozed = await f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 1, schedule: { preset: 'm30', timezone: IST } });
  assert.equal(snoozed.followup.revision, 2); assert.equal(snoozed.followup.dueAt, '2026-11-15T12:30:00.000Z'); assert.equal(snoozed.previousDueAt, callback.dueAt);
  await assert.rejects(f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 1, schedule: { preset: 'm30', timezone: IST } }), error => error.code === 'CRM_REVISION_CONFLICT');
  await assert.rejects(f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 2, schedule: { preset: 'custom', timezone: IST, localDateTime: '2026-11-20T09:00' } }), /Snooze/);
  const moved = await f.act({ action: 'followup_reschedule', id: callback.id, expectedRevision: 2, schedule: { preset: 'custom', timezone: IST, localDateTime: '2026-11-20T09:00' } });
  assert.equal(moved.followup.dueAt, '2026-11-20T03:30:00.000Z'); assert.equal(moved.currentFollowup.revision, 3);

  // Completing and reopening through the existing follow-up form is recorded in the same history.
  await mutateCrmFollowup(f.env, SALES, { action: 'update', requestId: crypto.randomUUID(), id: callback.id, expectedRevision: 3, status: 'completed' });
  await assert.rejects(f.act({ action: 'followup_reschedule', id: callback.id, expectedRevision: 4, schedule: { preset: 'm15', timezone: IST } }), error => error.code === 'CRM_FOLLOWUP_CLOSED');
  await mutateCrmFollowup(f.env, SALES, { action: 'update', requestId: crypto.randomUUID(), id: callback.id, expectedRevision: 4, status: 'open' });
  await mutateCrmFollowup(f.env, SALES, { action: 'update', requestId: crypto.randomUUID(), id: callback.id, expectedRevision: 5, status: 'cancelled' });
  const activity = await getCrmRecordActivity(f.env, SALES, 'leads', 'lead-fixture', { now: NOW });
  assert.deepEqual(activity.followupHistory.map(row => [row.action, row.revision]).sort((a, b) => a[1] - b[1]), [['created', 1], ['snoozed', 2], ['rescheduled', 3], ['completed', 4], ['reopened', 5], ['cancelled', 6]]);
  assert.equal(activity.followupHistory.find(row => row.action === 'snoozed').timezone, IST);
  assert.equal(activity.followups[0].status, 'cancelled');
});

test('limited users cannot snooze follow-ups on records reassigned away from them', async t => {
  const f = fixture(t);
  const { callback } = await f.call({ disposition: 'callback', callback: { preset: 'm15', timezone: IST } });
  f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 1, schedule: { preset: 'm30', timezone: IST } }), error => error.status === 403);
  const otherSnooze = await f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 1, schedule: { preset: 'tomorrow', timezone: IST } }, OTHER);
  assert.equal(otherSnooze.followup.revision, 2);
});

test('retries return the original receipt, mismatched reuse is refused and lost acknowledgements recover', async t => {
  const f = fixture(t), requestId = crypto.randomUUID(), input = { requestId, action: 'tag_add', module: 'leads', recordId: 'lead-fixture', label: 'Hot lead' };
  f.state.loseAcknowledgment = true;
  const recovered = await f.act(input);
  assert.equal(recovered.duplicate, true); assert.equal(recovered.tag.label, 'Hot lead');
  const again = await f.act(input);
  assert.equal(again.duplicate, true); assert.equal(f.count('ops_crm_record_tags'), 1); assert.equal(f.count('events'), 1);
  await assert.rejects(f.act({ ...input, label: 'Cold lead' }), error => error.code === 'CRM_REQUEST_CONFLICT');
  await assert.rejects(f.act(input, MANAGER), error => error.code === 'CRM_REQUEST_CONFLICT');
  const receipt = await getCrmActivityRequest(f.env, SALES, requestId);
  assert.equal(receipt.requestId, requestId); assert.deepEqual(receipt.tags.map(tag => tag.label), ['Hot lead']);
  await assert.rejects(getCrmActivityRequest(f.env, MANAGER, requestId), error => error.code === 'CRM_REQUEST_NOT_FOUND');
  f.assign('leads', 'lead-fixture', OTHER.id);
  await assert.rejects(getCrmActivityRequest(f.env, SALES, requestId), error => error.status === 403, 'receipts follow current access');
});

test('an identical callback or snooze resent later returns its saved receipt instead of a conflict', async t => {
  const f = fixture(t), later = { now: NOW + 3 * 3600000 };
  const callInput = { requestId: crypto.randomUUID(), action: 'call_log', module: 'leads', recordId: 'lead-fixture', disposition: 'callback', note: '', callback: { preset: 'm15', timezone: IST } };
  const saved = await f.act(callInput);
  const replayed = await f.act(callInput, SALES, later);
  assert.equal(replayed.duplicate, true); assert.equal(replayed.callback.dueAt, saved.callback.dueAt);
  const snoozeInput = { requestId: crypto.randomUUID(), action: 'followup_snooze', id: saved.callback.id, expectedRevision: 1, schedule: { preset: 'm30', timezone: IST } };
  const snoozed = await f.act(snoozeInput);
  const again = await f.act(snoozeInput, SALES, later);
  assert.equal(again.duplicate, true); assert.equal(again.followup.dueAt, snoozed.followup.dueAt); assert.equal(again.currentFollowup.revision, 2);
  // A custom time that has passed since the first save still replays to its receipt.
  const customInput = { requestId: crypto.randomUUID(), action: 'call_log', module: 'leads', recordId: 'lead-fixture', disposition: 'callback', callback: { preset: 'custom', timezone: IST, localDateTime: '2026-11-15T18:00' } };
  const custom = await f.act(customInput);
  assert.equal((await f.act(customInput, SALES, { now: NOW + 86400000 })).callback.dueAt, custom.callback.dueAt);
  await assert.rejects(f.act({ ...snoozeInput, schedule: { preset: 'm60', timezone: IST } }, SALES, later), error => error.code === 'CRM_REQUEST_CONFLICT');
  assert.equal(f.count('ops_crm_calls'), 2); assert.equal(f.count('ops_crm_followup_history'), 3);
});

test('each activity write is one batch of at most five statements', async t => {
  const f = fixture(t);
  const tag = await f.tag('Hot lead');
  await f.act({ action: 'tag_remove', module: 'leads', recordId: 'lead-fixture', tagId: tag.tag.id });
  const { callback } = await f.call({ disposition: 'callback', callback: { preset: 'm15', timezone: IST } });
  await f.act({ action: 'followup_snooze', id: callback.id, expectedRevision: 1, schedule: { preset: 'm30', timezone: IST } });
  assert.deepEqual(f.state.batches, [5, 4, 5, 4]);
});
