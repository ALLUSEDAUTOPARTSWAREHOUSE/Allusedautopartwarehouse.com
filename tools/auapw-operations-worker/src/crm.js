/** Personal app preferences and internal follow-ups bound to current record access.
 * This module does not call communication providers or change source records.
 */
import { rank, moduleFor } from './data.js';
import { recordPeriod, reportingPeriods } from './periods.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TASK_FIELDS = 'id,module,record_id,kind,title,note,due_at,status,revision,created_at,updated_at';
const PREFERENCE_KEYS = ['emailClient','displayName','signature','justcallEmail','justcallLine'];
const DEFAULT_PREFERENCES = Object.freeze({ emailClient: 'system', displayName: '', signature: '', justcallEmail: '', justcallLine: '' });
const OFFICIAL_LINKS = Object.freeze({ justcallDialer: 'https://app.justcall.io/dialer', gmailInbox: 'https://mail.google.com/mail/u/0/#inbox', outlookInbox: 'https://outlook.office.com/mail/' });

function issue(message, status = 400, code = 'INVALID_CRM_INPUT') {
  const error = new Error(message); error.status = status; error.code = code; error.crm = true; throw error;
}
function actor(user) {
  if (!user || typeof user.id !== 'string' || !user.id || user.id.length > 200) issue('Sign in to use your CRM workspace.', 401, 'UNAUTHORIZED');
  if (rank(user) < 1) issue('Your account cannot use this staff CRM workspace.', 403, 'FORBIDDEN');
}
function storage() { issue('CRM storage is unavailable. Apply the reviewed OPS migration or restore its connection.', 503, 'CRM_STORAGE_UNAVAILABLE'); }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) issue('The CRM request contains unsupported fields.');
}
function text(value, maximum, label, minimum = 0) {
  if (typeof value !== 'string') issue(`Enter a valid ${label}.`);
  const result = value.trim();
  if (result.length < minimum || result.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(result)) issue(`Enter a ${label} between ${minimum} and ${maximum} characters.`);
  return result;
}
function uuid(value, label = 'request reference') { if (typeof value !== 'string' || !UUID.test(value)) issue(`A valid ${label} is required.`); return value.toLowerCase(); }
function revision(value, minimum = 0) { if (!Number.isSafeInteger(value) || value < minimum || value >= 2147483647) issue('Reload the current revision before saving.'); return value; }
function moduleAndRecord(module, recordId) {
  if (!['leads','orders'].includes(module)) issue('Follow-ups belong to a lead or order.');
  if (typeof recordId !== 'string' || !recordId.trim() || recordId.length > 200 || /[\u0000-\u001f]/.test(recordId)) issue('Choose a valid lead or order.');
  if (/^manual-/i.test(recordId)) {
    const match = recordId.match(/^manual-(lead|order):(.+)$/i);
    if (!match || match[1].toLowerCase() !== (module === 'leads' ? 'lead' : 'order') || !UUID.test(match[2])) issue('The manual record does not belong to this workspace.');
  }
}
function dueDate(value) {
  if (typeof value !== 'string') issue('Choose a follow-up date and time with a timezone.');
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/);
  if (!match) issue('Choose a valid ISO follow-up date and time with a timezone.');
  const [, year, month, day, hour, minute, second = '0', , zone] = match;
  const y = Number(year), m = Number(month), d = Number(day), h = Number(hour), min = Number(minute), sec = Number(second);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0), monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > monthDays[m - 1] || h > 23 || min > 59 || sec > 59 || (zone !== 'Z' && (Number(zone.slice(1,3)) > 14 || Number(zone.slice(4)) > 59 || Number(zone.slice(1,3)) === 14 && Number(zone.slice(4)) !== 0))) issue('Choose a real calendar date and time.');
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) issue('Choose a valid follow-up date and time.');
  return instant.toISOString();
}
async function all(db, sql, params = []) { if (!db) throw new Error('Missing database binding'); return (await db.prepare(sql).bind(...params).all()).results || []; }
async function first(db, sql, params = []) { if (!db) throw new Error('Missing database binding'); return db.prepare(sql).bind(...params).first(); }
async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}
async function verifyActor(user, verifySession) {
  if (!verifySession) return;
  const current = await verifySession(); actor(current);
  if (current.id !== user.id || current.role !== user.role) issue('The signed-in account or its role changed. Reload before saving.', 403, 'SESSION_CHANGED');
}
function limited(user) { return rank(user) < 3; }

async function recordAccess(env, user, module, recordId, { existence = true } = {}) {
  actor(user); moduleAndRecord(module, recordId); moduleFor(module, user);
  const manual = /^manual-/i.test(recordId);
  const checkAssignment = async () => {
    let assignment;
    try { assignment = await first(env.OPS, 'SELECT assigned_to FROM record_state WHERE module=? AND record_id=?', [module, recordId]); } catch { storage(); }
    if (assignment?.assigned_to !== user.id) issue('This record is not currently assigned to your account.', 403, 'CRM_RECORD_FORBIDDEN');
  };
  if (limited(user)) await checkAssignment();
  if (existence) {
    let record;
    try { record = manual ? await first(env.OPS, 'SELECT id FROM ops_manual_records WHERE module=? AND id=?', [module, recordId]) : await first(env.READ, `SELECT id FROM ${module === 'leads' ? 'parts_requests' : 'orders'} WHERE id=?`, [recordId]); }
    catch { issue('The source record could not be verified.', 503, 'CRM_RECORD_UNAVAILABLE'); }
    if (!record) issue('The lead or order was not found.', 404, 'CRM_RECORD_NOT_FOUND');
    // Do not return a task/receipt to an owner who lost access during the source read.
    if (limited(user)) await checkAssignment();
  }
}
function assignmentGuard(user, module, recordId) {
  const conditions = [], values = [];
  if (limited(user)) { conditions.push('EXISTS(SELECT 1 FROM record_state WHERE module=? AND record_id=? AND assigned_to=?)'); values.push(module, recordId, user.id); }
  if (/^manual-/i.test(recordId)) { conditions.push('EXISTS(SELECT 1 FROM ops_manual_records WHERE module=? AND id=?)'); values.push(module, recordId); }
  return { sql: conditions.length ? conditions.join(' AND ') : '1=1', values };
}
function followup(row, asOf = Date.now()) {
  if (!row) return null;
  if (!UUID.test(row.id) || !['leads','orders'].includes(row.module) || !['call','email','task'].includes(row.kind) || !['open','completed','cancelled'].includes(row.status) || !Number.isSafeInteger(row.revision) || row.revision < 1 || !Number.isFinite(Date.parse(row.due_at))) storage();
  return { id: row.id, module: row.module, recordId: row.record_id, kind: row.kind, title: row.title, note: row.note, dueAt: row.due_at, status: row.status, revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at, overdue: row.status === 'open' && Date.parse(row.due_at) < asOf };
}
async function taskRow(env, id) { try { return await first(env.OPS, `SELECT ${TASK_FIELDS} FROM ops_crm_followups WHERE id=?`, [id]); } catch { storage(); } }
async function currentTask(env, user, id) {
  const row = await taskRow(env, id);
  if (!row) issue('Follow-up not found.', 404, 'CRM_FOLLOWUP_NOT_FOUND');
  await recordAccess(env, user, row.module, row.record_id);
  return followup(row);
}
async function requestRow(env, requestId) {
  try { return await first(env.OPS, 'SELECT request_id,actor_id,resource,entity_id,module,record_id,payload_hash,receipt_json FROM ops_crm_requests WHERE request_id=?', [requestId]); } catch { storage(); }
}

function preferences(value) {
  keys(value, PREFERENCE_KEYS);
  if (PREFERENCE_KEYS.some(key => !Object.hasOwn(value, key))) issue('Include every personal communication preference.');
  if (!['system','gmail','outlook'].includes(value.emailClient)) issue('Choose System email, Gmail or Outlook.');
  const justcallEmail = text(value.justcallEmail, 254, 'JustCall account email').toLowerCase();
  if (justcallEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(justcallEmail)) issue('Enter a valid JustCall account email or leave it blank.');
  return { emailClient: value.emailClient, displayName: text(value.displayName, 120, 'display name'), signature: text(value.signature, 2000, 'signature'), justcallEmail, justcallLine: text(value.justcallLine, 80, 'JustCall line label') };
}
/** The JustCall API key and secret as one Authorization value, or null when either is missing or malformed. */
export function justcallCredentials(env) {
  const usable = value => typeof value === 'string' && value.trim() && value.length <= 2048 && !/[\r\n\u0000]/.test(value);
  return env && usable(env.JUSTCALL_API_KEY) && usable(env.JUSTCALL_API_SECRET) ? `${env.JUSTCALL_API_KEY.trim()}:${env.JUSTCALL_API_SECRET.trim()}` : null;
}
function settingsResponse(value = DEFAULT_PREFERENCES, version = 0, updatedAt = null, apiConnected = false) {
  return { ok: true, storageReady: true, revision: version, preferences: { ...value }, updatedAt,
    connections: { justcall: { dialerReady: true, apiConnected }, email: { composeReady: true, inboxConnected: false } }, officialLinks: { ...OFFICIAL_LINKS }, canManageTeam: false };
}
export async function getCommunicationSettings(env, user) {
  actor(user); let row;
  try { row = await first(env.OPS, 'SELECT schema_version,preferences_json,revision,updated_at FROM ops_communication_preferences WHERE user_id=?', [user.id]); }
  catch { storage(); }
  const apiConnected = Boolean(justcallCredentials(env));
  if (!row) return settingsResponse(DEFAULT_PREFERENCES, 0, null, apiConnected);
  try {
    if (row.schema_version !== 1 || !Number.isSafeInteger(row.revision) || row.revision < 1) storage();
    return settingsResponse(preferences(JSON.parse(row.preferences_json)), row.revision, row.updated_at, apiConnected);
  } catch { storage(); }
}
async function receiptResponse(env, user, row, duplicate = true) {
  if (!row || row.actor_id !== user.id) issue('No saved CRM request was found for this account.', 404, 'CRM_REQUEST_NOT_FOUND');
  let saved;
  try { saved = JSON.parse(row.receipt_json); } catch { storage(); }
  if (!saved || saved.requestId !== row.request_id) storage();
  if (row.resource === 'communication_settings') {
    if (!saved.settings?.preferences || row.entity_id !== user.id) storage();
    let settings;
    try {
      if (!Number.isSafeInteger(saved.settings.revision) || saved.settings.revision < 1) storage();
      settings = settingsResponse(preferences(saved.settings.preferences), saved.settings.revision, saved.settings.updatedAt, Boolean(justcallCredentials(env)));
    } catch { storage(); }
    return { ok: true, requestId: row.request_id, duplicate, settings, currentSettings: await getCommunicationSettings(env, user) };
  }
  if (row.resource !== 'followup' || saved.followup?.id !== row.entity_id || saved.followup?.module !== row.module || saved.followup?.recordId !== row.record_id) storage();
  const currentFollowup = await currentTask(env, user, row.entity_id);
  return { ok: true, requestId: row.request_id, duplicate, followup: saved.followup, currentFollowup };
}
export async function getCrmRequest(env, user, requestId) {
  actor(user); requestId = uuid(requestId);
  return receiptResponse(env, user, await requestRow(env, requestId));
}
function checkReceipt(row, user, digest, resource) {
  if (row && (row.actor_id !== user.id || row.payload_hash !== digest || row.resource !== resource)) issue('This CRM request reference belongs to a different submission.', 409, 'CRM_REQUEST_CONFLICT');
}
async function committedResponse(env, user, requestId, digest, resource, execute) {
  let results;
  try { results = await execute(); }
  catch {
    const recovered = await requestRow(env, requestId); checkReceipt(recovered, user, digest, resource);
    if (recovered) return receiptResponse(env, user, recovered);
    storage();
  }
  if (results?.[0]?.meta?.changes === 0) issue('This record or its current assignment changed. Reload before saving.', 409, 'CRM_REVISION_CONFLICT');
  const saved = await requestRow(env, requestId); checkReceipt(saved, user, digest, resource);
  if (!saved) storage();
  return receiptResponse(env, user, saved, false);
}

export async function saveCommunicationSettings(env, user, input, { verifySession } = {}) {
  actor(user); keys(input, ['requestId','expectedRevision','preferences']);
  const requestId = uuid(input.requestId), expectedRevision = revision(input.expectedRevision), values = preferences(input.preferences);
  const digest = await hash({ resource: 'communication_settings', requestId, expectedRevision, preferences: values });
  const prior = await requestRow(env, requestId); checkReceipt(prior, user, digest, 'communication_settings');
  if (prior) return receiptResponse(env, user, prior);
  const current = await getCommunicationSettings(env, user);
  if (current.revision !== expectedRevision) issue('Your communication preferences changed. Reload before saving.', 409, 'CRM_REVISION_CONFLICT');
  await verifyActor(user, verifySession);
  const nextRevision = expectedRevision + 1, updatedAt = new Date().toISOString(), saved = settingsResponse(values, nextRevision, updatedAt);
  const receipt = JSON.stringify({ requestId, settings: saved }), matched = 'user_id=? AND revision=? AND last_request_id=?', matchValues = [user.id, nextRevision, requestId];
  return committedResponse(env, user, requestId, digest, 'communication_settings', () => env.OPS.batch([
    env.OPS.prepare(`INSERT INTO ops_communication_preferences(user_id,schema_version,preferences_json,revision,last_request_id,updated_at)
      SELECT ?,1,?,?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM ops_communication_preferences WHERE user_id=? AND revision=?)
      ON CONFLICT(user_id) DO UPDATE SET preferences_json=excluded.preferences_json,revision=excluded.revision,last_request_id=excluded.last_request_id,updated_at=excluded.updated_at
      WHERE ops_communication_preferences.revision=?`).bind(user.id, JSON.stringify(values), nextRevision, requestId, updatedAt, expectedRevision, user.id, expectedRevision, expectedRevision),
    env.OPS.prepare(`INSERT INTO ops_crm_requests(request_id,actor_id,resource,entity_id,module,record_id,payload_hash,receipt_json,created_at)
      SELECT ?,?,'communication_settings',?,'','',?,?,? FROM ops_communication_preferences WHERE ${matched}`).bind(requestId, user.id, user.id, digest, receipt, updatedAt, ...matchValues),
    env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at)
      SELECT ?,?,?,?,'communication_settings_saved','',?,'updated',?,? FROM ops_communication_preferences WHERE ${matched}`)
      .bind('crm:' + requestId, user.id, String(user.name || 'Staff member').slice(0, 200), user.role, user.id, `Personal communication preferences saved; revision ${nextRevision}.`, updatedAt, ...matchValues),
  ]));
}

/** Classifies a follow-up save for its history row: status changes win over due-date changes. */
export function followupHistoryAction(before, after) {
  if (!before) return 'created';
  if (before.status !== after.status) return after.status === 'open' ? 'reopened' : after.status;
  return before.due_at !== after.due_at ? 'rescheduled' : 'updated';
}

function taskInput(input) {
  if (!object(input) || !['create','update'].includes(input.action)) issue('Choose a follow-up create or update action.');
  const creating = input.action === 'create';
  keys(input, creating ? ['action','requestId','module','recordId','kind','title','note','dueAt','expectedRevision'] : ['action','requestId','id','expectedRevision','kind','title','note','dueAt','status']);
  const requestId = uuid(input.requestId), result = { action: input.action, requestId };
  if (creating) { moduleAndRecord(input.module, input.recordId); result.module = input.module; result.recordId = input.recordId; result.expectedRevision = revision(input.expectedRevision ?? 0); if (result.expectedRevision !== 0) issue('New follow-ups start at revision zero.'); }
  else { result.id = uuid(input.id, 'follow-up ID'); result.expectedRevision = revision(input.expectedRevision, 1); }
  const patch = ['kind','title','note','dueAt','status'].filter(key => Object.hasOwn(input, key));
  if (!creating && !patch.length) issue('Choose at least one follow-up field to update.');
  if (creating || patch.includes('kind')) { if (!['call','email','task'].includes(input.kind)) issue('Choose Call, Email or Task.'); result.kind = input.kind; }
  if (creating || patch.includes('title')) result.title = text(input.title, 160, 'follow-up title', 1);
  if (creating || patch.includes('note')) result.note = text(input.note ?? '', 2000, 'follow-up note');
  if (creating || patch.includes('dueAt')) result.dueAt = dueDate(input.dueAt);
  if (creating) result.status = 'open';
  else if (patch.includes('status')) { if (!['open','completed','cancelled'].includes(input.status)) issue('Choose an open, completed or cancelled status.'); result.status = input.status; }
  return result;
}

export async function mutateCrmFollowup(env, user, input, { verifySession } = {}) {
  actor(user); const values = taskInput(input), requestId = values.requestId, digest = await hash({ resource: 'followup', ...values });
  const prior = await requestRow(env, requestId); checkReceipt(prior, user, digest, 'followup');
  if (prior) return receiptResponse(env, user, prior);
  const creating = values.action === 'create';
  let existing = null;
  if (!creating) {
    existing = await taskRow(env, values.id);
    if (!existing) issue('Follow-up not found.', 404, 'CRM_FOLLOWUP_NOT_FOUND');
    await recordAccess(env, user, existing.module, existing.record_id);
    if (existing.revision !== values.expectedRevision) issue('This follow-up changed. Reload its current revision before saving.', 409, 'CRM_REVISION_CONFLICT');
  } else await recordAccess(env, user, values.module, values.recordId);
  const id = existing?.id || crypto.randomUUID(), module = existing?.module || values.module, recordId = existing?.record_id || values.recordId;
  const updatedAt = new Date().toISOString(), nextRevision = values.expectedRevision + 1;
  const next = { id, module, record_id: recordId, kind: values.kind ?? existing?.kind, title: values.title ?? existing?.title, note: values.note ?? existing?.note, due_at: values.dueAt ?? existing?.due_at, status: values.status ?? existing?.status, revision: nextRevision, created_at: existing?.created_at || updatedAt, updated_at: updatedAt };
  const saved = followup(next), receipt = JSON.stringify({ requestId, followup: saved });
  await verifyActor(user, verifySession);
  const guard = assignmentGuard(user, module, recordId), matched = 'id=? AND revision=? AND last_request_id=?', matchValues = [id, nextRevision, requestId];
  const historyAction = followupHistoryAction(existing, next);
  const change = creating ? env.OPS.prepare(`INSERT INTO ops_crm_followups(id,module,record_id,kind,title,note,due_at,status,revision,last_request_id,created_by,updated_by,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,1,?,?,?,?,? WHERE ${guard.sql}`).bind(id, module, recordId, next.kind, next.title, next.note, next.due_at, next.status, requestId, user.id, user.id, next.created_at, updatedAt, ...guard.values)
    : env.OPS.prepare(`UPDATE ops_crm_followups SET kind=?,title=?,note=?,due_at=?,status=?,revision=?,last_request_id=?,updated_by=?,updated_at=? WHERE id=? AND revision=? AND ${guard.sql}`)
      .bind(next.kind, next.title, next.note, next.due_at, next.status, nextRevision, requestId, user.id, updatedAt, id, values.expectedRevision, ...guard.values);
  return committedResponse(env, user, requestId, digest, 'followup', () => env.OPS.batch([
    change,
    env.OPS.prepare(`INSERT INTO ops_crm_requests(request_id,actor_id,resource,entity_id,module,record_id,payload_hash,receipt_json,created_at)
      SELECT ?,?,'followup',?,?,?,?,?,? FROM ops_crm_followups WHERE ${matched}`).bind(requestId, user.id, id, module, recordId, digest, receipt, updatedAt, ...matchValues),
    env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,? FROM ops_crm_followups WHERE ${matched}`).bind('crm:' + requestId, user.id, String(user.name || 'Staff member').slice(0, 200), user.role, creating ? 'crm_followup_created' : 'crm_followup_updated', module, recordId, next.status, `Internal ${next.kind} follow-up ${creating ? 'created' : 'updated'}; revision ${nextRevision}. No customer communication was sent.`, updatedAt, ...matchValues),
    env.OPS.prepare(`INSERT INTO ops_crm_followup_history(id,followup_id,module,record_id,action,from_due_at,to_due_at,from_status,to_status,timezone,revision,actor_id,actor_name,created_at)
      SELECT ?,id,module,record_id,?,?,due_at,?,status,'',revision,?,?,? FROM ops_crm_followups WHERE ${matched}`)
      .bind('f:' + requestId, historyAction, existing?.due_at ?? null, existing?.status ?? null, user.id, String(user.name || 'Staff member').slice(0, 200), updatedAt, ...matchValues),
  ]));
}

export async function getCrmWorkspace(env, user, { status = 'open', page = 1, period = 'all', tag = '', now = Date.now() } = {}) {
  actor(user);
  if (!['open','completed','cancelled','all'].includes(status)) issue('Choose open, completed, cancelled or all follow-ups.');
  if (tag) tag = uuid(tag, 'tag');
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) issue('Choose a valid follow-up page.');
  let selected;
  try { selected = recordPeriod(period, now); } catch { issue('Choose All time, This month or Last month.'); }
  if (period === 'this_month') selected.to = reportingPeriods(now).current.calendarEnd;
  const asOf = new Date(now).toISOString(), pageSize = 25, clauses = [], params = [];
  if (limited(user)) { clauses.push('s.assigned_to=?'); params.push(user.id); }
  if (status !== 'all') { clauses.push('f.status=?'); params.push(status); }
  if (selected.from) { clauses.push('julianday(f.due_at)>=julianday(?) AND julianday(f.due_at)<julianday(?)'); params.push(selected.from, selected.to); }
  if (tag) { clauses.push('EXISTS(SELECT 1 FROM ops_crm_record_tags rt WHERE rt.module=f.module AND rt.record_id=f.record_id AND rt.tag_id=?)'); params.push(tag); }
  const where = clauses.length ? clauses.join(' AND ') : '1=1', from = 'ops_crm_followups f LEFT JOIN record_state s ON s.module=f.module AND s.record_id=f.record_id';
  let rows, total;
  const settings = await getCommunicationSettings(env, user);
  try {
    const [records, count] = await Promise.all([
      all(env.OPS, `SELECT ${TASK_FIELDS.split(',').map(field => 'f.' + field).join(',')} FROM ${from} WHERE ${where} ORDER BY f.due_at ASC,f.id ASC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]),
      first(env.OPS, `SELECT count(*) AS n FROM ${from} WHERE ${where}`, params),
    ]);
    rows = records; total = Number(count?.n || 0);
  } catch { storage(); }
  if (limited(user) && rows.length) {
    let current;
    try { current = await all(env.OPS, `SELECT f.id,f.revision FROM ops_crm_followups f JOIN record_state s ON s.module=f.module AND s.record_id=f.record_id WHERE s.assigned_to=? AND f.id IN (SELECT value FROM json_each(?))`, [user.id, JSON.stringify(rows.map(row => row.id))]); }
    catch { storage(); }
    const versions = new Map(current.map(row => [row.id, row.revision]));
    if (rows.some(row => versions.get(row.id) !== row.revision)) issue('Your assigned follow-ups changed while the workspace was loading. Reload to see the current records.', 409, 'CRM_SCOPE_CHANGED');
  }
  return { ok: true, storageReady: true, scope: limited(user) ? 'assigned_to_you' : 'business', asOf, period: { ...selected, dateField: 'due_at' }, tag: tag || null, followups: { rows: rows.map(row => followup(row, Date.parse(asOf))), total, page, pageSize }, settings };
}

// Shared with crm-activity.js so tags, calls and callbacks use the same access, validation and receipt rules.
export { issue, actor, storage, keys, text, uuid, revision, hash, all, first, verifyActor, limited, recordAccess, assignmentGuard, followup, moduleAndRecord };
