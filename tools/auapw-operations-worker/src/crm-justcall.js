/** JustCall call history for leads and orders (requirement CRM-07).
 * The portal only reads JustCall: it never places a call or messages a customer. Calls are copied
 * into OPS keyed by the record and JustCall's own call ID, so syncing again updates them in place.
 * Call notes, recordings and transcripts are not stored.
 */
import { issue, actor, storage, keys, all, first, verifyActor, limited, recordAccess, assignmentGuard, moduleAndRecord, justcallCredentials } from './crm.js';

const CALLS_URL = 'https://api.justcall.io/v2.1/calls';
const PER_PAGE = 100, MAX_PAGES = 2, MAX_RESPONSE_BYTES = 2 * 1024 * 1024, SHOWN = 50;
const CALL_FIELDS = 'call_id,contact_number,direction,call_type,disposition,agent_name,agent_email,line_number,called_at,duration_seconds,last_synced_at';

/** Digits with a country code, as JustCall expects. A 10-digit number is read as US/Canada. */
export function justcallNumber(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const digits = String(value).replace(/\D/g, '');
  if (digits.length === 10) return '1' + digits;
  return digits.length >= 11 && digits.length <= 15 && !digits.startsWith('0') ? digits : null;
}
export function justcallConfigured(env) { return Boolean(justcallCredentials(env)); }

const clean = (value, limit) => typeof value === 'string' && value.trim() ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : null;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
function providerError(code, message) { issue(message, code === 'JUSTCALL_RATE_LIMITED' ? 429 : 502, code); }

/** One JustCall call reduced to what the portal keeps. */
export function justcallCall(value) {
  const row = object(value);
  const id = typeof row?.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0 ? String(row.id) : typeof row?.id === 'string' && /^[1-9]\d{0,19}$/.test(row.id) ? row.id : null;
  if (!row || !id) providerError('JUSTCALL_UNAVAILABLE', 'JustCall returned a call without its call ID, so the history could not be verified.');
  const info = object(row.call_info), duration = object(row.call_duration);
  const date = clean(row.call_date, 10), time = clean(row.call_time, 8);
  // call_date and call_time are documented as UTC.
  const stamp = date && time && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}:\d{2}$/.test(time) ? `${date}T${time}.000Z` : null;
  const direction = clean(info?.direction, 20)?.toLowerCase(), seconds = duration?.total_duration;
  return {
    id, contactNumber: justcallNumber(clean(row.contact_number, 40)),
    direction: direction === 'incoming' || direction === 'outgoing' ? direction : null,
    callType: clean(info?.type, 80), disposition: clean(info?.disposition, 200),
    agentName: clean(row.agent_name, 120), agentEmail: clean(row.agent_email, 254)?.toLowerCase() ?? null, lineNumber: clean(row.justcall_number, 40),
    calledAt: stamp && Number.isFinite(Date.parse(stamp)) ? stamp : null,
    durationSeconds: typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null,
  };
}

async function readPage(response) {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) providerError('JUSTCALL_FORBIDDEN', 'JustCall rejected the API credentials. Check the API key, secret and plan in JustCall.');
    if (response.status === 429) providerError('JUSTCALL_RATE_LIMITED', 'JustCall rate limit reached. Wait a minute before syncing again.');
    providerError('JUSTCALL_UNAVAILABLE', `JustCall could not return call history (HTTP ${response.status}).`);
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) { await response.body?.cancel().catch(() => undefined); providerError('JUSTCALL_UNAVAILABLE', 'JustCall returned an unsupported response.'); }
  const reader = response.body?.getReader();
  if (!reader) providerError('JUSTCALL_UNAVAILABLE', 'JustCall returned an empty response.');
  const decoder = new TextDecoder();
  let raw = '', bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); providerError('JUSTCALL_UNAVAILABLE', 'JustCall returned more data than expected.'); }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  let body = null;
  try { body = object(JSON.parse(raw)); } catch { body = null; }
  if (!body || !Array.isArray(body.data) || body.data.length > PER_PAGE || body.status === 'error' || body.status === 'fail' || body.error) providerError('JUSTCALL_UNAVAILABLE', 'JustCall returned an unrecognized call list.');
  return body;
}
// null: JustCall says there is no next page. 'unknown': a link we cannot safely follow, so the history is incomplete.
function nextPage(body) {
  if (body.next_page_link === null || body.next_page_link === undefined || body.next_page_link === '') return null;
  if (typeof body.next_page_link !== 'string') return 'unknown';
  try {
    const next = new URL(body.next_page_link), base = new URL(CALLS_URL);
    const page = next.searchParams.get('page'), last = next.searchParams.get('last_call_id_fetched');
    if (next.origin !== base.origin || next.pathname !== base.pathname || !page || !/^[1-9]\d{0,4}$/.test(page) || (last !== null && !/^\d{1,20}$/.test(last))) return 'unknown';
    return { page, last };
  } catch { return 'unknown'; }
}
async function listCalls(authorization, number, fetcher) {
  const calls = [];
  let position = { page: '1', last: null };
  for (let fetched = 0; position && fetched < MAX_PAGES; fetched++) {
    const url = new URL(CALLS_URL);
    url.search = new URLSearchParams({ contact_number: number, per_page: String(PER_PAGE), page: position.page, sort: 'id', order: 'desc', fetch_ai_data: 'false', fetch_queue_data: 'false' }).toString();
    if (position.last) url.searchParams.set('last_call_id_fetched', position.last);
    let response;
    try { response = await fetcher(url.toString(), { method: 'GET', headers: { Authorization: authorization, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(12000) }); }
    catch { providerError('JUSTCALL_UNAVAILABLE', 'JustCall could not be reached. Try the sync again.'); }
    const body = await readPage(response);
    calls.push(...body.data.map(justcallCall));
    const next = nextPage(body);
    if (next === 'unknown') return { calls, complete: false };
    position = next;
  }
  return { calls, complete: position === null };
}

async function recordPhone(env, module, recordId) {
  try {
    if (/^manual-/i.test(recordId)) return (await first(env.OPS, "SELECT json_extract(record_json,'$.phone') AS phone FROM ops_manual_records WHERE module=? AND id=?", [module, recordId]))?.phone ?? null;
    return (await first(env.READ, `SELECT phone FROM ${module === 'leads' ? 'parts_requests' : 'orders'} WHERE id=?`, [recordId]))?.phone ?? null;
  } catch { issue('The lead or order phone number could not be read.', 503, 'CRM_RECORD_UNAVAILABLE'); }
}
const callRow = row => ({ id: row.call_id, contactNumber: row.contact_number, direction: row.direction, callType: row.call_type, disposition: row.disposition, agentName: row.agent_name, agentEmail: row.agent_email, lineNumber: row.line_number, calledAt: row.called_at, durationSeconds: row.duration_seconds, lastSyncedAt: row.last_synced_at });

/** Saved JustCall calls for one record. `available` is false until crm-justcall-schema.sql is applied to OPS. */
export async function recordJustcallHistory(env, module, recordId) {
  const configured = justcallConfigured(env);
  let rows;
  try { rows = await all(env.OPS, `SELECT ${CALL_FIELDS} FROM ops_crm_justcall_calls WHERE module=? AND record_id=? ORDER BY called_at DESC,call_id DESC LIMIT ?`, [module, recordId, SHOWN]); }
  catch { return { configured, available: false, calls: [], lastSyncedAt: null }; }
  const calls = rows.map(callRow);
  return { configured, available: true, calls, lastSyncedAt: calls.reduce((latest, item) => !latest || item.lastSyncedAt > latest ? item.lastSyncedAt : latest, null) };
}

/** Copies one lead's or order's recent JustCall calls (JustCall keeps about three months) into OPS.
 * Only calls whose customer number equals the record's number are saved.
 * @param fetcher - Injected for tests; defaults to the global fetch.
 */
export async function syncRecordJustcall(env, user, input, { verifySession, fetcher = fetch, now = Date.now() } = {}) {
  actor(user);
  keys(input, ['module','recordId']);
  moduleAndRecord(input.module, input.recordId);
  const { module, recordId } = input;
  await recordAccess(env, user, module, recordId);
  const authorization = justcallCredentials(env);
  if (!authorization) issue('JustCall is not connected. Add the JUSTCALL_API_KEY and JUSTCALL_API_SECRET secrets to this Worker.', 503, 'JUSTCALL_NOT_CONFIGURED');
  const number = justcallNumber(await recordPhone(env, module, recordId));
  if (!number) issue(`This ${module === 'leads' ? 'lead' : 'order'} has no full phone number JustCall can search.`, 409, 'JUSTCALL_NO_NUMBER');
  try { await first(env.OPS, 'SELECT 1 FROM ops_crm_justcall_calls LIMIT 1'); } catch { storage(); }
  const { calls, complete } = await listCalls(authorization, number, fetcher);
  const matched = [...new Map(calls.filter(item => item.contactNumber === number).map(item => [item.id, item])).values()];
  const unmatched = calls.length - calls.filter(item => item.contactNumber === number).length;
  let existing;
  try { existing = await all(env.OPS, 'SELECT call_id FROM ops_crm_justcall_calls WHERE module=? AND record_id=? AND call_id IN (SELECT value FROM json_each(?))', [module, recordId, JSON.stringify(matched.map(item => item.id))]); }
  catch { storage(); }
  const added = matched.length - existing.length, at = new Date(now).toISOString(), guard = assignmentGuard(user, module, recordId);
  const rows = JSON.stringify(matched.map(item => ({ id: item.id, number: item.contactNumber, direction: item.direction, type: item.callType, disposition: item.disposition, agent: item.agentName, agentEmail: item.agentEmail, line: item.lineNumber, at: item.calledAt, seconds: item.durationSeconds })));
  const eventId = 'crm-justcall:' + crypto.randomUUID();
  await verifyActor(user, verifySession);
  try {
    // One JSON parameter carries every call, so a full sync stays one atomic two-statement batch within D1's bound-parameter limit.
    await env.OPS.batch([
      env.OPS.prepare(`INSERT INTO ops_crm_justcall_calls(module,record_id,call_id,contact_number,direction,call_type,disposition,agent_name,agent_email,line_number,called_at,duration_seconds,first_synced_at,last_synced_at,synced_by)
        SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.number'),json_extract(value,'$.direction'),json_extract(value,'$.type'),json_extract(value,'$.disposition'),json_extract(value,'$.agent'),json_extract(value,'$.agentEmail'),json_extract(value,'$.line'),json_extract(value,'$.at'),json_extract(value,'$.seconds'),?,?,?
        FROM json_each(?) WHERE ${guard.sql}
        ON CONFLICT(module,record_id,call_id) DO UPDATE SET direction=excluded.direction,call_type=excluded.call_type,disposition=excluded.disposition,agent_name=excluded.agent_name,agent_email=excluded.agent_email,line_number=excluded.line_number,called_at=excluded.called_at,duration_seconds=excluded.duration_seconds,last_synced_at=excluded.last_synced_at,synced_by=excluded.synced_by`)
        .bind(module, recordId, at, at, user.id, rows, ...guard.values),
      env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard.sql}`)
        .bind(eventId, user.id, String(user.name || 'Staff member').slice(0, 200), user.role, 'crm_justcall_synced', module, recordId, complete ? 'synced' : 'partial', `JustCall sync: ${matched.length} call(s) matched this record's number (${added} new), ${unmatched} for other numbers skipped${complete ? '' : '; older calls were not read'}. No call was placed.`, at, ...guard.values),
    ]);
  } catch { storage(); }
  // A limited owner who lost the assignment mid-sync wrote nothing (the guard) and must not see the record's calls.
  if (limited(user)) await recordAccess(env, user, module, recordId, { existence: false });
  let audited;
  try { audited = await first(env.OPS, 'SELECT id FROM events WHERE id=?', [eventId]); } catch { storage(); }
  if (!audited) issue('This record\'s assignment moved during the sync. Reload before syncing again.', 409, 'CRM_REVISION_CONFLICT');
  return { ok: true, module, recordId, number, received: calls.length, saved: matched.length, added, unmatched, complete, syncedAt: at, justcall: await recordJustcallHistory(env, module, recordId) };
}
