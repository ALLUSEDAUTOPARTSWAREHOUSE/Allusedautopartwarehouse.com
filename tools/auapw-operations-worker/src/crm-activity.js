/** CRM record activity: custom tags, call dispositions, callback scheduling and follow-up history.
 * Every write is an internal record. This module does not call, email or message customers,
 * and it never changes source leads or orders.
 */
import {
  issue, actor, storage, keys, text, uuid, revision, hash, all, first, verifyActor, limited,
  recordAccess, assignmentGuard, followup, moduleAndRecord,
} from './crm.js';
import { recordJustcallHistory } from './crm-justcall.js';

export const CALL_DISPOSITIONS = Object.freeze({
  answered: 'Answered', voicemail: 'Left voicemail', no_answer: 'No answer', callback: 'Callback requested',
  interested: 'Interested', quote: 'Quote', not_interested: 'Not interested', wrong_number: 'Wrong number', closed: 'Closed',
});
export const SCHEDULE_PRESETS = Object.freeze({ m15: 15, m30: 30, m60: 60, m120: 120, tomorrow: null, custom: null });
// "Tomorrow" means the next calendar day in the chosen timezone, at this local hour.
export const TOMORROW_HOUR = 10;
const ACTIONS = ['tag_add','tag_remove','call_log','followup_snooze','followup_reschedule'];
const TAG_CATALOG_LIMIT = 200, MAX_SCHEDULE_DAYS = 366, PAST_TOLERANCE_MS = 60000;
const TASK_FIELDS = 'id,module,record_id,kind,title,note,due_at,status,revision,created_at,updated_at';
const actorName = user => String(user.name || 'Staff member').slice(0, 200);

function tagLabel(value) {
  const label = text(value, 40, 'tag name', 1).replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &'+./_-]*$/u.test(label)) issue('Tag names start with a letter or number and use letters, numbers, spaces and & \' + . / _ - only.');
  return { label, key: label.toLowerCase() };
}

/** Accepts IANA zone names the runtime recognises (for example Asia/Kolkata or America/New_York) and UTC. */
export function timeZone(value) {
  if (typeof value !== 'string' || value.length > 64 || !/^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(value)) issue('Choose a valid timezone, such as Asia/Kolkata or America/New_York.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); } catch { issue('Choose a timezone this portal recognises.'); }
  return value;
}
function wallClock(instant, zone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(instant));
  const value = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  return { year: value.year, month: value.month, day: value.day, hour: value.hour % 24, minute: value.minute, second: value.second };
}
function offsetAt(instant, zone) {
  const wall = wallClock(instant, zone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(instant / 1000) * 1000;
}
/** Converts a local wall-clock time in a timezone to a UTC instant; rejects times skipped by a daylight-saving change. */
export function zonedToUtc({ year, month, day, hour, minute }, zone) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = wall - offsetAt(wall, zone);
  instant = wall - offsetAt(instant, zone);
  const check = wallClock(instant, zone);
  if (check.year !== year || check.month !== month || check.day !== day || check.hour !== hour || check.minute !== minute) issue('That local time does not exist in the chosen timezone because of a daylight-saving change. Choose another time.');
  return instant;
}
function localDateTime(value) {
  const match = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) issue('Enter the custom callback time as a local date and time.');
  const [year, month, day, hour, minute] = match.slice(1).map(Number), leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > days[month - 1] || hour > 23 || minute > 59) issue('Choose a real calendar date and time.');
  return { year, month, day, hour, minute };
}

/** Validates the shape of a schedule request without reading the clock.
 * @param value - `{ preset, timezone, localDateTime? }`; presets are m15, m30, m60, m120, tomorrow and custom.
 * @param allowCustom - Snoozes use the relative presets and tomorrow only.
 * @returns The normalized request. It is what a request's payload hash covers, so an identical
 * replay later still matches its saved receipt even though its presets would now resolve differently.
 */
function scheduleRequest(value, { allowCustom = true } = {}) {
  keys(value, ['preset','timezone','localDateTime']);
  if (!Object.hasOwn(SCHEDULE_PRESETS, value.preset) || (!allowCustom && value.preset === 'custom')) issue(allowCustom ? 'Choose 15, 30, 60 or 120 minutes, tomorrow, or a custom time.' : 'Snooze for 15, 30, 60 or 120 minutes, or until tomorrow.');
  const zone = timeZone(value.timezone), preset = value.preset;
  if (preset !== 'custom') {
    if (Object.hasOwn(value, 'localDateTime')) issue('Only a custom schedule includes a local date and time.');
    return { preset, timezone: zone };
  }
  localDateTime(value.localDateTime);
  return { preset, timezone: zone, localDateTime: value.localDateTime };
}

/** Resolves a validated schedule request to a UTC due date at `now`. */
function scheduleDue(request, now) {
  const { preset, timezone: zone } = request;
  let instant;
  if (SCHEDULE_PRESETS[preset]) instant = now + SCHEDULE_PRESETS[preset] * 60000;
  else if (preset === 'tomorrow') {
    const today = wallClock(now, zone), next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
    instant = zonedToUtc({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: TOMORROW_HOUR, minute: 0 }, zone);
  } else {
    instant = zonedToUtc(localDateTime(request.localDateTime), zone);
    if (instant < now - PAST_TOLERANCE_MS) issue('Choose a callback time that has not already passed.');
  }
  if (instant > now + MAX_SCHEDULE_DAYS * 86400000) issue('Schedule callbacks within the next year.');
  return { preset, timezone: zone, dueAt: new Date(instant).toISOString() };
}

/** Validates a schedule request and resolves it to a UTC due date.
 * @param value - `{ preset, timezone, localDateTime? }`; presets are m15, m30, m60, m120, tomorrow and custom.
 * @param now - Current time in milliseconds, injected for tests.
 * @param allowCustom - Snoozes use the relative presets and tomorrow only.
 */
export function resolveSchedule(value, now, options = {}) {
  return scheduleDue(scheduleRequest(value, options), now);
}

function activityInput(input) {
  if (!input || typeof input !== 'object' || !ACTIONS.includes(input.action)) issue('Choose a supported CRM activity.');
  const action = input.action, base = { action, requestId: uuid(input.requestId) };
  if (action === 'tag_add' || action === 'tag_remove' || action === 'call_log') {
    const fields = { tag_add: ['label'], tag_remove: ['tagId'], call_log: ['disposition','note','callback'] }[action];
    keys(input, ['action','requestId','module','recordId', ...fields]);
    moduleAndRecord(input.module, input.recordId);
    Object.assign(base, { module: input.module, recordId: input.recordId });
    if (action === 'tag_add') Object.assign(base, tagLabel(input.label));
    else if (action === 'tag_remove') base.tagId = uuid(input.tagId, 'tag');
    else {
      if (!Object.hasOwn(CALL_DISPOSITIONS, input.disposition)) issue('Choose a call outcome.');
      base.disposition = input.disposition; base.note = text(input.note ?? '', 4000, 'conversation note');
      if (input.callback !== undefined && input.callback !== null) base.callback = scheduleRequest(input.callback);
      else if (input.disposition === 'callback') issue('Schedule the requested callback.');
    }
    return base;
  }
  keys(input, ['action','requestId','id','expectedRevision','schedule']);
  return { ...base, id: uuid(input.id, 'follow-up ID'), expectedRevision: revision(input.expectedRevision, 1), schedule: scheduleRequest(input.schedule, { allowCustom: action === 'followup_reschedule' }) };
}

async function requestRow(env, requestId) {
  try { return await first(env.OPS, 'SELECT request_id,actor_id,action,entity_id,module,record_id,payload_hash,receipt_json FROM ops_crm_activity_requests WHERE request_id=?', [requestId]); } catch { storage(); }
}
function checkReceipt(row, user, digest, action) {
  if (row && (row.actor_id !== user.id || row.payload_hash !== digest || row.action !== action)) issue('This CRM request reference belongs to a different submission.', 409, 'CRM_REQUEST_CONFLICT');
}
async function recordTags(env, module, recordId) {
  try {
    return (await all(env.OPS, 'SELECT t.id,t.label,rt.added_at,rt.added_by FROM ops_crm_record_tags rt JOIN ops_crm_tags t ON t.id=rt.tag_id WHERE rt.module=? AND rt.record_id=? ORDER BY t.label_key', [module, recordId]))
      .map(row => ({ id: row.id, label: row.label, addedAt: row.added_at, addedBy: row.added_by }));
  } catch { storage(); }
}
async function currentFollowup(env, id) {
  let row;
  try { row = await first(env.OPS, `SELECT ${TASK_FIELDS} FROM ops_crm_followups WHERE id=?`, [id]); } catch { storage(); }
  return row ? followup(row) : null;
}
async function receiptResponse(env, user, row, duplicate = true) {
  if (!row || row.actor_id !== user.id) issue('No saved CRM request was found for this account.', 404, 'CRM_REQUEST_NOT_FOUND');
  let saved;
  try { saved = JSON.parse(row.receipt_json); } catch { storage(); }
  if (!saved || saved.requestId !== row.request_id || saved.action !== row.action) storage();
  // A receipt never outlives the reader's current access to its record.
  await recordAccess(env, user, row.module, row.record_id);
  const response = { ok: true, ...saved, duplicate };
  if (row.action === 'tag_add' || row.action === 'tag_remove') response.tags = await recordTags(env, row.module, row.record_id);
  const followupId = row.action === 'call_log' ? saved.call?.callbackId : row.entity_id;
  if (followupId && row.action !== 'tag_add' && row.action !== 'tag_remove') response.currentFollowup = await currentFollowup(env, followupId);
  return response;
}
// `anchor` is the batch statement whose zero change count means the guarded write did not apply.
async function committed(env, user, requestId, digest, action, execute, anchor = 0) {
  let results;
  try { results = await execute(); }
  catch {
    const recovered = await requestRow(env, requestId); checkReceipt(recovered, user, digest, action);
    if (recovered) return receiptResponse(env, user, recovered);
    storage();
  }
  if (results?.[anchor]?.meta?.changes === 0) issue('This record, its tags or its follow-up changed, or its assignment moved. Reload before saving.', 409, 'CRM_REVISION_CONFLICT');
  const saved = await requestRow(env, requestId); checkReceipt(saved, user, digest, action);
  if (!saved) storage();
  return receiptResponse(env, user, saved, false);
}

/** Applies one tag, call or callback-schedule change with an idempotent receipt and audit event. */
export async function mutateCrmActivity(env, user, input, { verifySession, now = Date.now() } = {}) {
  actor(user);
  const values = activityInput(input), { requestId, action } = values, digest = await hash({ resource: 'crm_activity', ...values });
  const prior = await requestRow(env, requestId); checkReceipt(prior, user, digest, action);
  if (prior) return receiptResponse(env, user, prior);
  // Due dates are resolved only for a new submission, after the receipt lookup, because they depend on the clock.
  if (values.callback) values.callback = scheduleDue(values.callback, now);
  if (values.schedule) values.schedule = scheduleDue(values.schedule, now);
  const at = new Date(now).toISOString(), name = actorName(user);
  if (action === 'followup_snooze' || action === 'followup_reschedule') return scheduleFollowup(env, user, values, digest, at, name, { verifySession });
  await recordAccess(env, user, values.module, values.recordId);
  const { module, recordId } = values, guard = assignmentGuard(user, module, recordId);
  const event = (eventAction, outcome, detail, exists) => env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${exists.sql}`).bind('crm-activity:' + requestId, user.id, name, user.role, eventAction, module, recordId, outcome, detail, at, ...exists.values);
  const receiptFor = (entityId, body, exists) => env.OPS.prepare(`INSERT INTO ops_crm_activity_requests(request_id,actor_id,action,entity_id,module,record_id,payload_hash,receipt_json,created_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE ${exists.sql}`).bind(requestId, user.id, action, entityId, module, recordId, digest, JSON.stringify({ requestId, action, module, recordId, ...body }), at, ...exists.values);

  if (action === 'tag_add') {
    let existing;
    try { existing = await first(env.OPS, 'SELECT t.id,t.label,EXISTS(SELECT 1 FROM ops_crm_record_tags rt WHERE rt.tag_id=t.id AND rt.module=? AND rt.record_id=?) AS applied FROM ops_crm_tags t WHERE t.label_key=?', [module, recordId, values.key]); }
    catch { storage(); }
    if (existing?.applied) issue(`This ${module === 'leads' ? 'lead' : 'order'} already has the tag ${existing.label}.`, 409, 'CRM_TAG_EXISTS');
    if (!existing) {
      let count;
      try { count = await first(env.OPS, 'SELECT count(*) AS n FROM ops_crm_tags'); } catch { storage(); }
      if (Number(count?.n) >= TAG_CATALOG_LIMIT) issue(`The tag list is full (${TAG_CATALOG_LIMIT} tags). Reuse an existing tag.`, 409, 'CRM_TAG_LIMIT');
    }
    const tagId = existing?.id || crypto.randomUUID(), label = existing?.label || values.label;
    const historyId = 'a:' + requestId, applied = { sql: 'EXISTS(SELECT 1 FROM ops_crm_tag_history WHERE id=?)', values: [historyId] };
    await verifyActor(user, verifySession);
    // The tag row comes first because D1 enforces the link's foreign key. If another request
    // created the same name with a different ID meanwhile, the link is skipped and reported as a conflict.
    return committed(env, user, requestId, digest, action, () => env.OPS.batch([
      env.OPS.prepare(`INSERT INTO ops_crm_tags(id,label,label_key,created_by,created_at) SELECT ?,?,?,?,? WHERE ${guard.sql} ON CONFLICT DO NOTHING`)
        .bind(tagId, label, values.key, user.id, at, ...guard.values),
      env.OPS.prepare(`INSERT INTO ops_crm_record_tags(module,record_id,tag_id,added_by,added_at,last_request_id)
        SELECT ?,?,?,?,?,? WHERE ${guard.sql} AND EXISTS(SELECT 1 FROM ops_crm_tags WHERE id=?) ON CONFLICT DO NOTHING`)
        .bind(module, recordId, tagId, user.id, at, requestId, ...guard.values, tagId),
      env.OPS.prepare(`INSERT INTO ops_crm_tag_history(id,module,record_id,tag_id,tag_label,action,actor_id,actor_name,created_at)
        SELECT ?,?,?,id,label,'added',?,?,? FROM ops_crm_tags WHERE id=? AND EXISTS(SELECT 1 FROM ops_crm_record_tags WHERE tag_id=? AND last_request_id=?)`)
        .bind(historyId, module, recordId, user.id, name, at, tagId, tagId, requestId),
      receiptFor(tagId, { tag: { id: tagId, label }, created: !existing }, applied),
      event('crm_tag_added', 'tagged', `Tag "${label}" added${existing ? '' : ' (new tag)'}.`, applied),
    ]), 1);
  }

  if (action === 'tag_remove') {
    let tag;
    try { tag = await first(env.OPS, 'SELECT t.id,t.label FROM ops_crm_record_tags rt JOIN ops_crm_tags t ON t.id=rt.tag_id WHERE rt.module=? AND rt.record_id=? AND rt.tag_id=?', [module, recordId, values.tagId]); }
    catch { storage(); }
    if (!tag) issue('That tag is not on this record. Reload its current tags.', 404, 'CRM_TAG_NOT_FOUND');
    const historyId = 'a:' + requestId, removed = { sql: 'EXISTS(SELECT 1 FROM ops_crm_tag_history WHERE id=?)', values: [historyId] };
    await verifyActor(user, verifySession);
    return committed(env, user, requestId, digest, action, () => env.OPS.batch([
      env.OPS.prepare(`INSERT INTO ops_crm_tag_history(id,module,record_id,tag_id,tag_label,action,actor_id,actor_name,created_at)
        SELECT ?,rt.module,rt.record_id,t.id,t.label,'removed',?,?,? FROM ops_crm_record_tags rt JOIN ops_crm_tags t ON t.id=rt.tag_id WHERE rt.module=? AND rt.record_id=? AND rt.tag_id=? AND ${guard.sql}`)
        .bind(historyId, user.id, name, at, module, recordId, tag.id, ...guard.values),
      env.OPS.prepare(`DELETE FROM ops_crm_record_tags WHERE module=? AND record_id=? AND tag_id=? AND ${removed.sql}`).bind(module, recordId, tag.id, ...removed.values),
      receiptFor(tag.id, { tag: { id: tag.id, label: tag.label } }, removed),
      event('crm_tag_removed', 'untagged', `Tag "${tag.label}" removed.`, removed),
    ]));
  }

  // call_log: the call row is the anchor; an optional callback follow-up and its history depend on it.
  const callId = crypto.randomUUID(), callbackId = values.callback ? crypto.randomUUID() : null, label = CALL_DISPOSITIONS[values.disposition];
  const call = { id: callId, module, recordId, disposition: values.disposition, dispositionLabel: label, note: values.note, callbackId, actorId: user.id, actorName: name, createdAt: at };
  const logged = { sql: 'EXISTS(SELECT 1 FROM ops_crm_calls WHERE id=?)', values: [callId] };
  const statements = [
    env.OPS.prepare(`INSERT INTO ops_crm_calls(id,request_id,module,record_id,disposition,note,callback_id,actor_id,actor_name,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard.sql}`)
      .bind(callId, requestId, module, recordId, values.disposition, values.note, callbackId, user.id, name, at, ...guard.values),
  ];
  let callback = null;
  if (callbackId) {
    const title = values.disposition === 'callback' ? 'Call back — callback requested' : `Call back — ${label.toLowerCase()}`;
    const note = values.note.length > 2000 ? values.note.slice(0, 1999) + '…' : values.note;
    callback = followup({ id: callbackId, module, record_id: recordId, kind: 'call', title, note, due_at: values.callback.dueAt, status: 'open', revision: 1, created_at: at, updated_at: at }, now);
    statements.push(
      env.OPS.prepare(`INSERT INTO ops_crm_followups(id,module,record_id,kind,title,note,due_at,status,revision,last_request_id,created_by,updated_by,created_at,updated_at)
        SELECT ?,?,?,'call',?,?,?,'open',1,?,?,?,?,? WHERE ${logged.sql}`).bind(callbackId, module, recordId, title, note, values.callback.dueAt, requestId, user.id, user.id, at, at, ...logged.values),
      env.OPS.prepare(`INSERT INTO ops_crm_followup_history(id,followup_id,module,record_id,action,from_due_at,to_due_at,from_status,to_status,timezone,revision,actor_id,actor_name,created_at)
        SELECT ?,?,?,?,'created',NULL,?,NULL,'open',?,1,?,?,? WHERE ${logged.sql}`).bind('a:' + requestId, callbackId, module, recordId, values.callback.dueAt, values.callback.timezone, user.id, name, at, ...logged.values),
    );
  }
  const scheduled = values.callback ? ` Callback scheduled for ${values.callback.dueAt} (${values.callback.timezone}).` : '';
  statements.push(
    receiptFor(callId, { call, callback, schedule: values.callback || null }, logged),
    event('crm_call_logged', values.disposition, `Call outcome recorded: ${label}.${scheduled} No customer communication was sent by the portal.`, logged),
  );
  await verifyActor(user, verifySession);
  return committed(env, user, requestId, digest, action, () => env.OPS.batch(statements));
}

async function scheduleFollowup(env, user, values, digest, at, name, { verifySession }) {
  const { requestId, action, schedule } = values;
  let existing;
  try { existing = await first(env.OPS, `SELECT ${TASK_FIELDS} FROM ops_crm_followups WHERE id=?`, [values.id]); } catch { storage(); }
  if (!existing) issue('Follow-up not found.', 404, 'CRM_FOLLOWUP_NOT_FOUND');
  await recordAccess(env, user, existing.module, existing.record_id);
  if (existing.revision !== values.expectedRevision) issue('This follow-up changed. Reload its current revision before saving.', 409, 'CRM_REVISION_CONFLICT');
  if (existing.status !== 'open') issue('Only open follow-ups can be snoozed or rescheduled. Reopen it first.', 409, 'CRM_FOLLOWUP_CLOSED');
  const { module, record_id: recordId } = existing, guard = assignmentGuard(user, module, recordId), nextRevision = existing.revision + 1;
  const historyAction = action === 'followup_snooze' ? 'snoozed' : 'rescheduled';
  const saved = followup({ ...existing, due_at: schedule.dueAt, revision: nextRevision, updated_at: at }, Date.parse(at));
  const matched = { sql: 'EXISTS(SELECT 1 FROM ops_crm_followups WHERE id=? AND revision=? AND last_request_id=?)', values: [existing.id, nextRevision, requestId] };
  const receipt = JSON.stringify({ requestId, action, module, recordId, followup: saved, schedule, previousDueAt: existing.due_at });
  await verifyActor(user, verifySession);
  return committed(env, user, requestId, digest, action, () => env.OPS.batch([
    env.OPS.prepare(`UPDATE ops_crm_followups SET due_at=?,revision=?,last_request_id=?,updated_by=?,updated_at=? WHERE id=? AND revision=? AND status='open' AND ${guard.sql}`)
      .bind(schedule.dueAt, nextRevision, requestId, user.id, at, existing.id, existing.revision, ...guard.values),
    env.OPS.prepare(`INSERT INTO ops_crm_followup_history(id,followup_id,module,record_id,action,from_due_at,to_due_at,from_status,to_status,timezone,revision,actor_id,actor_name,created_at)
      SELECT ?,?,?,?,?,?,?,'open','open',?,?,?,?,? WHERE ${matched.sql}`)
      .bind('a:' + requestId, existing.id, module, recordId, historyAction, existing.due_at, schedule.dueAt, schedule.timezone, nextRevision, user.id, name, at, ...matched.values),
    env.OPS.prepare(`INSERT INTO ops_crm_activity_requests(request_id,actor_id,action,entity_id,module,record_id,payload_hash,receipt_json,created_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE ${matched.sql}`).bind(requestId, user.id, action, existing.id, module, recordId, digest, receipt, at, ...matched.values),
    env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${matched.sql}`)
      .bind('crm-activity:' + requestId, user.id, name, user.role, 'crm_followup_' + historyAction, module, recordId, 'open', `Follow-up ${historyAction} from ${existing.due_at} to ${schedule.dueAt} (${schedule.timezone}); revision ${nextRevision}.`, at, ...matched.values),
  ]));
}

export async function getCrmActivityRequest(env, user, requestId) {
  actor(user); requestId = uuid(requestId);
  return receiptResponse(env, user, await requestRow(env, requestId));
}

/** Tags, call log and follow-ups with their change history for one lead or order the reader may access. */
export async function getCrmRecordActivity(env, user, module, recordId, { now = Date.now() } = {}) {
  await recordAccess(env, user, module, recordId);
  let results;
  try {
    results = await Promise.all([
      recordTags(env, module, recordId),
      all(env.OPS, 'SELECT id,label FROM ops_crm_tags ORDER BY label_key LIMIT ?', [TAG_CATALOG_LIMIT]),
      all(env.OPS, 'SELECT id,disposition,note,callback_id,actor_id,actor_name,created_at FROM ops_crm_calls WHERE module=? AND record_id=? ORDER BY created_at DESC,id DESC LIMIT 50', [module, recordId]),
      all(env.OPS, `SELECT ${TASK_FIELDS} FROM ops_crm_followups WHERE module=? AND record_id=? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END,due_at ASC,id ASC LIMIT 50`, [module, recordId]),
      all(env.OPS, 'SELECT id,followup_id,action,from_due_at,to_due_at,from_status,to_status,timezone,revision,actor_name,created_at FROM ops_crm_followup_history WHERE module=? AND record_id=? ORDER BY created_at DESC,id DESC LIMIT 100', [module, recordId]),
      all(env.OPS, 'SELECT id,tag_id,tag_label,action,actor_name,created_at FROM ops_crm_tag_history WHERE module=? AND record_id=? ORDER BY created_at DESC,id DESC LIMIT 50', [module, recordId]),
    ]);
  } catch (error) { if (error?.crm) throw error; storage(); }
  // Do not return activity to an owner who lost the assignment while it was being read.
  if (limited(user)) await recordAccess(env, user, module, recordId, { existence: false });
  const [tags, catalog, calls, followups, history, tagHistory] = results, justcall = await recordJustcallHistory(env, module, recordId);
  return {
    ok: true, module, recordId, asOf: new Date(now).toISOString(), tags, catalog: catalog.map(row => ({ id: row.id, label: row.label })),
    calls: calls.map(row => ({ id: row.id, disposition: row.disposition, dispositionLabel: CALL_DISPOSITIONS[row.disposition] || row.disposition, note: row.note, callbackId: row.callback_id, actorName: row.actor_name, createdAt: row.created_at })),
    followups: followups.map(row => followup(row, now)),
    followupHistory: history.map(row => ({ id: row.id, followupId: row.followup_id, action: row.action, fromDueAt: row.from_due_at, toDueAt: row.to_due_at, fromStatus: row.from_status, toStatus: row.to_status, timezone: row.timezone, revision: row.revision, actorName: row.actor_name, createdAt: row.created_at })),
    tagHistory: tagHistory.map(row => ({ id: row.id, tagId: row.tag_id, label: row.tag_label, action: row.action, actorName: row.actor_name, createdAt: row.created_at })),
    dispositions: Object.entries(CALL_DISPOSITIONS).map(([key, label]) => ({ key, label })),
    schedulePresets: Object.keys(SCHEDULE_PRESETS), tomorrowHour: TOMORROW_HOUR, justcall,
  };
}

/** The tag catalog with usage counts; limited roles count only records currently assigned to them. */
export async function listCrmTags(env, user) {
  actor(user);
  const scoped = limited(user);
  let rows;
  try {
    rows = await all(env.OPS, `SELECT t.id,t.label,count(rt.record_id) AS records FROM ops_crm_tags t
      LEFT JOIN ops_crm_record_tags rt ON rt.tag_id=t.id${scoped ? ' AND EXISTS(SELECT 1 FROM record_state s WHERE s.module=rt.module AND s.record_id=rt.record_id AND s.assigned_to=?)' : ''}
      GROUP BY t.id ORDER BY t.label_key LIMIT ?`, scoped ? [user.id, TAG_CATALOG_LIMIT] : [TAG_CATALOG_LIMIT]);
  } catch { storage(); }
  return { ok: true, scope: scoped ? 'assigned_to_you' : 'business', tags: rows.map(row => ({ id: row.id, label: row.label, records: Number(row.records) })) };
}
