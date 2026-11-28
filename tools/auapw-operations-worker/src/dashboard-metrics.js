/** Read-only monthly reporting, plus separate manager-entered actual costs in OPS.
 * No catalog costs, estimated costs, customer identities or payment mutations.
 */
import { rank, moduleFor } from './data.js';
import { reportingPeriods } from './periods.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const MAX_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_PAID_ORDERS = 5000;
const MAX_ASSIGNED_ORDERS = 5000;
const OFFSET_MS = 330 * 60000;
const PAID = "lower(trim(o.payment_status)) IN ('paid','refunded','partially_refunded')";
const COST_FIELDS = 'order_id,currency,purchase_cents,shipping_cents,other_cents,revision,updated_at,note';

function problem(message, status = 400, code = 'INVALID_DASHBOARD_REQUEST') {
  const error = new Error(message); error.status = status; error.code = code; error.dashboard = true; throw error;
}
function actor(user, minimum = 1) {
  if (!user || typeof user.id !== 'string' || !user.id || user.id.length > 200) problem('Sign in to view this report.', 401, 'UNAUTHORIZED');
  if (rank(user) < minimum) problem('Your role cannot access these financial records.', 403, 'FORBIDDEN');
  moduleFor('orders', user);
}
function orderIdentifier(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[\u0000-\u001f]/.test(value) || /^manual-(?:order|lead):/i.test(value)) problem('Choose a source order for actual cost entry.', 400, 'INVALID_COST_ORDER');
  return value;
}
function requestIdentifier(value) {
  if (typeof value !== 'string' || !UUID.test(value)) problem('A valid cost request reference is required.', 400, 'INVALID_COST_REQUEST');
  return value.toLowerCase();
}
async function all(db, sql, values = []) {
  if (!db) throw new Error('Reporting database binding unavailable.');
  const result = await db.prepare(sql).bind(...values).all();
  return result.results || [];
}
async function first(db, sql, values = []) {
  if (!db) throw new Error('Reporting database binding unavailable.');
  return db.prepare(sql).bind(...values).first();
}
function storageProblem() { problem('Actual-cost storage is unavailable. Apply the reviewed OPS migration or restore its connection.', 503, 'COST_STORAGE_UNAVAILABLE'); }
function exactInteger(value, { signed = false } = {}) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+$/.test(value))) return null;
  try { const number = BigInt(value); return (!signed && number < 0n) || number > MAX_CENTS || number < -MAX_CENTS ? null : number; } catch { return null; }
}
function numberCents(value) { return value <= MAX_CENTS && value >= -MAX_CENTS ? Number(value) : null; }
function costRecord(row) {
  if (!row) return null;
  const purchase = exactInteger(row.purchase_cents), shipping = exactInteger(row.shipping_cents), other = exactInteger(row.other_cents);
  if ([purchase, shipping, other].includes(null) || numberCents(purchase + shipping + other) === null || row.currency !== 'USD' || !Number.isSafeInteger(row.revision) || row.revision < 1) storageProblem();
  return { orderId: row.order_id, currency: 'USD', purchaseCents: Number(purchase), shippingCents: Number(shipping), otherCents: Number(other), totalCents: Number(purchase + shipping + other), revision: row.revision, updatedAt: row.updated_at, note: row.note || '' };
}
async function currentCost(env, orderId) {
  try { return costRecord(await first(env.OPS, `SELECT ${COST_FIELDS} FROM ops_order_costs WHERE order_id=?`, [orderId])); } catch { storageProblem(); }
}
async function verifySourceOrder(env, orderId) {
  let order;
  try { order = await first(env.READ, 'SELECT id,currency FROM orders WHERE id=?', [orderId]); } catch { problem('The source order could not be verified.', 503, 'SOURCE_ORDER_UNAVAILABLE'); }
  if (!order) problem('Source order not found.', 404, 'SOURCE_ORDER_NOT_FOUND');
  if (String(order.currency || '').trim().toUpperCase() !== 'USD') problem('Actual cost entry currently supports verified USD orders only.', 400, 'UNSUPPORTED_ORDER_CURRENCY');
}
async function receiptRow(env, requestId) {
  try { return await first(env.OPS, 'SELECT request_id,order_id,actor_id,payload_hash,receipt_json FROM ops_order_cost_events WHERE request_id=?', [requestId]); } catch { storageProblem(); }
}
async function receiptResponse(env, user, row, { duplicate = true } = {}) {
  if (!row || row.actor_id !== user.id) problem('No saved cost request was found for this account.', 404, 'COST_REQUEST_NOT_FOUND');
  let receipt;
  try { receipt = JSON.parse(row.receipt_json); } catch { storageProblem(); }
  if (!receipt || receipt.requestId !== row.request_id || receipt.cost?.orderId !== row.order_id || receipt.cost?.currency !== 'USD') storageProblem();
  return { ok: true, requestId: row.request_id, duplicate, cost: receipt.cost, currentCost: await currentCost(env, row.order_id), message: duplicate ? 'This actual-cost entry was already saved. The original saved revision is unchanged; the current costs are also shown.' : 'Actual direct costs entered. No source order or payment was changed.' };
}

export async function getOrderCosts(env, user, orderId) {
  actor(user, 3); orderIdentifier(orderId);
  await verifySourceOrder(env, orderId);
  const cost = await currentCost(env, orderId);
  return { ok: true, orderId, currency: 'USD', storageReady: true, revision: cost?.revision || 0, cost };
}

export async function getCostRequest(env, user, requestId) {
  actor(user, 3); requestId = requestIdentifier(requestId);
  return receiptResponse(env, user, await receiptRow(env, requestId));
}

function validateCosts(orderId, input) {
  const allowed = ['requestId', 'expectedRevision', 'purchaseCents', 'shippingCents', 'otherCents', 'note'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) problem('The cost entry contains unsupported fields.', 400, 'INVALID_COST_ENTRY');
  const requestId = requestIdentifier(input.requestId);
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision >= 2147483647) problem('Reload the current cost revision before saving.', 400, 'INVALID_COST_REVISION');
  for (const key of ['purchaseCents', 'shippingCents', 'otherCents']) if (!Object.hasOwn(input, key) || !Number.isSafeInteger(input[key]) || input[key] < 0) problem('Enter all three actual direct costs as nonnegative whole USD cents. Enter zero explicitly where applicable.', 400, 'INVALID_COST_AMOUNT');
  if (numberCents(BigInt(input.purchaseCents) + BigInt(input.shippingCents) + BigInt(input.otherCents)) === null) problem('The combined actual costs exceed the supported exact currency range.', 400, 'INVALID_COST_AMOUNT');
  const note = input.note ?? '';
  if (typeof note !== 'string' || note.trim().length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(note)) problem('Use a cost note of at most 2,000 characters.', 400, 'INVALID_COST_NOTE');
  return { orderId, requestId, expectedRevision: input.expectedRevision, purchaseCents: input.purchaseCents, shippingCents: input.shippingCents, otherCents: input.otherCents, note: note.trim() };
}
async function payloadHash(payload) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  return Array.from(new Uint8Array(buffer), value => value.toString(16).padStart(2, '0')).join('');
}

export async function saveOrderCosts(env, user, orderId, input, { verifySession } = {}) {
  actor(user, 3); orderIdentifier(orderId);
  const values = validateCosts(orderId, input), hash = await payloadHash(values);
  const priorReceipt = await receiptRow(env, values.requestId);
  if (priorReceipt) {
    if (priorReceipt.actor_id !== user.id || priorReceipt.order_id !== orderId || priorReceipt.payload_hash !== hash) problem('This cost request reference belongs to a different submission.', 409, 'COST_REQUEST_CONFLICT');
    return receiptResponse(env, user, priorReceipt);
  }
  await verifySourceOrder(env, orderId);
  const before = await currentCost(env, orderId);
  if ((before?.revision || 0) !== values.expectedRevision) problem('The actual costs changed. Reload the current revision and review your values before saving.', 409, 'COST_REVISION_CONFLICT');
  if (verifySession) {
    const current = await verifySession(); actor(current, 3);
    if (current.id !== user.id) problem('The signed-in account changed. Reload before saving costs.', 403, 'SESSION_CHANGED');
  }
  const updatedAt = new Date().toISOString(), revision = values.expectedRevision + 1;
  const cost = { orderId, currency: 'USD', purchaseCents: values.purchaseCents, shippingCents: values.shippingCents, otherCents: values.otherCents, totalCents: values.purchaseCents + values.shippingCents + values.otherCents, revision, updatedAt, note: values.note };
  const receipt = JSON.stringify({ requestId: values.requestId, cost });
  const matched = 'order_id=? AND revision=? AND last_request_id=?';
  const matchValues = [orderId, revision, values.requestId];
  let committed;
  try {
    committed = await env.OPS.batch([
      env.OPS.prepare(`INSERT INTO ops_order_costs(order_id,currency,purchase_cents,shipping_cents,other_cents,revision,last_request_id,updated_by,updated_at,note)
        SELECT ?,'USD',?,?,?,?,?,?,?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM ops_order_costs WHERE order_id=? AND revision=?)
        ON CONFLICT(order_id) DO UPDATE SET purchase_cents=excluded.purchase_cents,shipping_cents=excluded.shipping_cents,other_cents=excluded.other_cents,revision=excluded.revision,last_request_id=excluded.last_request_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at,note=excluded.note
        WHERE ops_order_costs.revision=?`).bind(orderId, values.purchaseCents, values.shippingCents, values.otherCents, revision, values.requestId, user.id, updatedAt, values.note, values.expectedRevision, orderId, values.expectedRevision, values.expectedRevision),
      env.OPS.prepare(`INSERT INTO ops_order_cost_events(request_id,order_id,actor_id,payload_hash,expected_revision,revision,receipt_json,created_at)
        SELECT ?,?,?,?,?,?,?,? FROM ops_order_costs WHERE ${matched}`).bind(values.requestId, orderId, user.id, hash, values.expectedRevision, revision, receipt, updatedAt, ...matchValues),
      env.OPS.prepare(`INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail,created_at)
        SELECT ?,?,?,?,'order_actual_costs_saved','orders',?,'recorded',?,? FROM ops_order_costs WHERE ${matched}`)
        .bind('order-cost:' + values.requestId, user.id, String(user.name || 'Manager').slice(0, 200), user.role, orderId, `Actual direct costs entered; revision ${revision}.`, updatedAt, ...matchValues),
    ]);
  } catch {
    // A lost acknowledgement or concurrent same-reference call can already have
    // committed. Only the immutable, actor-bound receipt proves that outcome.
    const recovered = await receiptRow(env, values.requestId);
    if (recovered && recovered.actor_id === user.id && recovered.order_id === orderId && recovered.payload_hash === hash) return receiptResponse(env, user, recovered);
    if (recovered) problem('This cost request reference belongs to a different submission.', 409, 'COST_REQUEST_CONFLICT');
    storageProblem();
  }
  if (committed?.[0]?.meta?.changes === 0) problem('The actual costs changed. Reload the current revision and review your values before saving.', 409, 'COST_REVISION_CONFLICT');
  const saved = await receiptRow(env, values.requestId);
  if (!saved || saved.actor_id !== user.id || saved.payload_hash !== hash) storageProblem();
  return receiptResponse(env, user, saved, { duplicate: false });
}

function dayOf(instant) { return new Date(Date.parse(instant) + OFFSET_MS).toISOString().slice(0, 10); }
function daySequence(from, to) {
  if (Date.parse(to) <= Date.parse(from)) return [];
  const start = Date.parse(from) + OFFSET_MS, last = Date.parse(to) - 1 + OFFSET_MS;
  const days = [];
  for (let value = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth(), new Date(start).getUTCDate()); value <= last; value += 86400000) days.push(new Date(value).toISOString().slice(0, 10));
  return days;
}
const EMPTY_ORDERS = () => ({ total: 0, new: 0, inProgress: 0, completed: 0, cancelled: 0, refunded: 0, other: 0 });
const EMPTY_WORKFLOW = () => ({ unreviewed: 0, inProgress: 0, confirmed: 0, unable: 0, followUp: 0, closed: 0, other: 0 });
const SOURCE_STATUS = { new: 'new', pending: 'new', paid: 'inProgress', processing: 'inProgress', shipped: 'inProgress', delivered: 'completed', completed: 'completed', cancelled: 'cancelled', canceled: 'cancelled', refunded: 'refunded' };
const WORKFLOW_STATUS = { unreviewed: 'unreviewed', in_progress: 'inProgress', confirmed: 'confirmed', unable: 'unable', follow_up: 'followUp', closed: 'closed' };
function nullValues(values) { return Object.fromEntries(Object.keys(values).map(key => [key, null])); }
function countOf(value) { return Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null; }
function belongs(row, window, comparable) { return row.day && row.day >= dayOf(window.from) && row.day <= dayOf(new Date(Date.parse(window.to) - 1).toISOString()) && (!comparable || row.comparable === 1); }
function moneyUnavailable(reason, margin = null) { return { available: false, reason, grossReceiptsCents: null, paidRevenueCents: null, refundsCents: null, netReceiptsCents: null, margin }; }

function sourceCountSQL(own) {
  return `SELECT date(o.created_at,'+330 minutes') AS day,lower(trim(o.status)) AS status,
    CASE WHEN julianday(o.created_at)<julianday(?) THEN 1 ELSE 0 END AS comparable,count(*) AS n
    FROM orders o WHERE ((julianday(o.created_at)>=julianday(?) AND julianday(o.created_at)<julianday(?)) OR julianday(o.created_at) IS NULL) ${own ? 'AND o.id IN (SELECT value FROM json_each(?))' : ''}
    GROUP BY day,status,comparable`;
}
function manualCountSQL(own) {
  return `SELECT date(r.created_at,'+330 minutes') AS day,COALESCE(s.status,'unreviewed') AS status,
    CASE WHEN julianday(r.created_at)<julianday(?) THEN 1 ELSE 0 END AS comparable,count(*) AS n
    FROM ops_manual_records r LEFT JOIN record_state s ON s.module=r.module AND s.record_id=r.id
    WHERE r.module='orders' ${own ? 'AND s.assigned_to=?' : ''} AND julianday(r.created_at)>=julianday(?) AND julianday(r.created_at)<julianday(?)
    GROUP BY day,status,comparable`;
}
function paidOrdersSQL(own) {
  return `SELECT o.id,o.currency,date(o.paid_at,'+330 minutes') AS day,
    CASE WHEN julianday(o.paid_at)<julianday(?) THEN 1 ELSE 0 END AS comparable,
    CAST(o.total_cents AS TEXT) AS total_cents,CAST(o.subtotal_cents AS TEXT) AS subtotal_cents,CAST(o.shipping_cents AS TEXT) AS shipping_cents,CAST(o.tax_cents AS TEXT) AS tax_cents,
    CASE WHEN typeof(o.total_cents)='integer' AND typeof(o.subtotal_cents)='integer' AND typeof(o.shipping_cents)='integer' AND typeof(o.tax_cents)='integer' THEN 1 ELSE 0 END AS amounts_integer,
    CAST(COALESCE(sum(r.amount_cents),0) AS TEXT) AS cohort_refunds_cents,CAST(COALESCE(sum(r.tax_cents),0) AS TEXT) AS cohort_refund_tax_cents,
    count(r.id) AS refund_count,
    sum(CASE WHEN r.id IS NOT NULL AND (julianday(r.created_at) IS NULL OR typeof(r.amount_cents)<>'integer' OR r.amount_cents<0 OR typeof(r.tax_cents)<>'integer' OR r.tax_cents<0 OR r.tax_cents>r.amount_cents) THEN 1 ELSE 0 END) AS invalid_refunds,
    sum(CASE WHEN r.id IS NOT NULL AND (typeof(r.parts_cents)<>'integer' OR typeof(r.shipping_cents)<>'integer' OR typeof(r.fee_cents)<>'integer' OR typeof(r.return_shipping_cents)<>'integer' OR r.parts_cents<0 OR r.shipping_cents<0 OR r.fee_cents<0 OR r.return_shipping_cents<0 OR r.amount_cents<>r.parts_cents+r.shipping_cents+r.tax_cents-r.fee_cents-r.return_shipping_cents) THEN 1 ELSE 0 END) AS incomplete_refund_tax
    FROM orders o LEFT JOIN refunds r ON r.order_id=o.id AND (julianday(r.created_at)<julianday(?) OR julianday(r.created_at) IS NULL)
    WHERE ${PAID} AND (julianday(o.paid_at)>=julianday(?) AND julianday(o.paid_at)<julianday(?) OR julianday(o.paid_at) IS NULL) ${own ? 'AND o.id IN (SELECT value FROM json_each(?))' : ''}
    GROUP BY o.id ORDER BY o.paid_at,o.id LIMIT ${MAX_PAID_ORDERS + 1}`;
}
function refundCashSQL(own) {
  return `SELECT date(r.created_at,'+330 minutes') AS day,
    CASE WHEN julianday(r.created_at)<julianday(?) THEN 1 ELSE 0 END AS comparable,
    CAST(COALESCE(sum(CASE WHEN upper(trim(o.currency))='USD' AND typeof(r.amount_cents)='integer' AND r.amount_cents>=0 THEN r.amount_cents ELSE 0 END),0) AS TEXT) AS refund_cents,
    sum(CASE WHEN o.id IS NULL OR typeof(r.amount_cents)<>'integer' OR r.amount_cents<0 THEN 1 ELSE 0 END) AS invalid_refunds,
    sum(CASE WHEN o.id IS NOT NULL AND upper(trim(o.currency))<>'USD' THEN 1 ELSE 0 END) AS excluded_currency,
    count(*) AS n FROM refunds r LEFT JOIN orders o ON o.id=r.order_id
    WHERE ((julianday(r.created_at)>=julianday(?) AND julianday(r.created_at)<julianday(?)) OR julianday(r.created_at) IS NULL) ${own ? 'AND o.id IN (SELECT value FROM json_each(?))' : ''}
    GROUP BY day,comparable`;
}
function validOrderMoney(order) {
  const total = exactInteger(order.total_cents), subtotal = exactInteger(order.subtotal_cents), shipping = exactInteger(order.shipping_cents), tax = exactInteger(order.tax_cents);
  return order.amounts_integer === 1 && ![total, subtotal, shipping, tax].includes(null) && subtotal + shipping + tax === total ? { total, subtotal, shipping, tax } : null;
}
function validCostMoney(row) {
  if (!row || row.currency !== 'USD') return null;
  const purchase = exactInteger(row.purchase_cents), shipping = exactInteger(row.shipping_cents), other = exactInteger(row.other_cents);
  if ([purchase, shipping, other].includes(null)) return null;
  const total = purchase + shipping + other;
  return total <= MAX_CENTS ? total : null;
}
function cohortMargin(order, money, costs) {
  const refunds = exactInteger(order.cohort_refunds_cents), recordedTax = exactInteger(order.cohort_refund_tax_cents);
  if (refunds === null || recordedTax === null || order.invalid_refunds || refunds > money.total || recordedTax > money.tax) return null;
  let taxRefund;
  if (refunds === 0n) taxRefund = 0n;
  else if (refunds === money.total) taxRefund = money.tax;
  else if (money.tax === 0n && recordedTax === 0n) taxRefund = 0n;
  else if (!order.incomplete_refund_tax) taxRefund = recordedTax;
  else return null;
  return money.total - money.tax - (refunds - taxRefund) - costs;
}

function summarizeMonth(window, data, { comparable = false, isPartial = false, calendarEnd = window.to } = {}) {
  const daily = daySequence(window.from, window.to).map(date => ({ date, sourceOrders: data.source ? 0 : null, manualOrders: data.manual ? 0 : null, paidRevenueCents: data.financialAccess && data.paid && data.refunds ? 0 : null, refundsCents: data.financialAccess && data.paid && data.refunds ? 0 : null, knownCostMarginCents: null }));
  const days = new Map(daily.map(day => [day.date, day]));
  const sourceOrders = EMPTY_ORDERS(), workflow = EMPTY_WORKFLOW(); let manualOrders = 0;
  for (const row of data.source || []) if (belongs(row, window, comparable)) { const count = countOf(row.n); if (count === null) continue; sourceOrders.total += count; sourceOrders[Object.hasOwn(SOURCE_STATUS, row.status) ? SOURCE_STATUS[row.status] : 'other'] += count; if (days.has(row.day)) days.get(row.day).sourceOrders += count; }
  for (const row of data.manual || []) if (belongs(row, window, comparable)) { const count = countOf(row.n); if (count === null) continue; manualOrders += count; workflow[Object.hasOwn(WORKFLOW_STATUS, row.status) ? WORKFLOW_STATUS[row.status] : 'other'] += count; if (days.has(row.day)) days.get(row.day).manualOrders += count; }
  const result = { key: window.key, label: window.label, startAt: window.from, endAt: calendarEnd, throughAt: window.to, isPartial,
    source: { available: !!data.source, orders: data.source ? sourceOrders : nullValues(sourceOrders), unallocatedOrders: (data.source || []).filter(row => !row.day).reduce((sum, row) => sum + (countOf(row.n) || 0), 0), reason: data.source ? '' : 'Source order counts are unavailable.' },
    manual: { available: !!data.manual, orders: { total: data.manual ? manualOrders : null, unpaid: data.manual ? manualOrders : null }, workflow: data.manual ? workflow : nullValues(workflow), reason: data.manual ? '' : 'Manual-order storage is unavailable.' }, daily, financials: null };
  if (!data.financialAccess) return result;
  let gross = 0n, revenue = 0n, refunds = 0n, margin = 0n, positive = 0n, negative = 0n;
  let totalPaid = 0, costed = 0, missingCost = 0, excludedMargin = 0, excludedCurrency = 0, invalid = false;
  const dailyRevenue = new Map(), dailyRefunds = new Map(), dailyMargin = new Map();
  const paid = (data.paid || []).filter(row => belongs(row, window, comparable));
  for (const order of paid) {
    if (String(order.currency || '').trim().toUpperCase() !== 'USD') { excludedCurrency++; continue; }
    totalPaid++;
    const money = validOrderMoney(order);
    if (!money) { invalid = true; excludedMargin++; continue; }
    gross += money.total; revenue += money.total - money.tax;
    dailyRevenue.set(order.day, (dailyRevenue.get(order.day) || 0n) + money.total - money.tax);
    const costRow = data.costs?.get(order.id);
    if (!costRow) { missingCost++; continue; }
    const cost = validCostMoney(costRow);
    const value = cost === null ? null : cohortMargin(order, money, cost);
    if (value === null) { excludedMargin++; continue; }
    costed++; margin += value; if (value >= 0n) positive += value; else negative += value;
    dailyMargin.set(order.day, (dailyMargin.get(order.day) || 0n) + value);
  }
  for (const row of data.refunds || []) if (belongs(row, window, comparable)) {
    const value = exactInteger(row.refund_cents);
    if (value === null || row.invalid_refunds) { invalid = true; continue; }
    refunds += value; excludedCurrency += Number(row.excluded_currency || 0);
    dailyRefunds.set(row.day, (dailyRefunds.get(row.day) || 0n) + value);
  }
  const undatedPaid = (data.paid || []).filter(order => !order.day).length;
  const undatedRefunds = (data.refunds || []).filter(row => !row.day).reduce((sum, row) => sum + Number(row.n || 0), 0);
  const overflow = [gross, revenue, refunds, gross - refunds, margin, positive, negative, ...dailyRevenue.values(), ...dailyRefunds.values(), ...dailyMargin.values()].some(value => numberCents(value) === null);
  const financialReady = !!data.paid && !!data.refunds && !data.truncated && !invalid && !overflow && !undatedPaid && !undatedRefunds;
  const marginAvailable = financialReady && data.costStorageReady && costed > 0;
  const marginReason = !data.costStorageReady ? 'Actual-cost storage is not ready.' : !totalPaid ? 'No recorded paid USD orders in this period.' : !costed ? 'Enter actual direct costs for paid orders. Orders with unknown costs or incomplete refund tax allocations cannot produce a margin.' : `${costed} of ${totalPaid} paid USD orders have usable actual costs and refund tax allocations. Unknown or incomplete orders are excluded; overhead and company net profit are not measured.`;
  const marginData = { available: marginAvailable, amountCents: marginAvailable ? Number(margin) : null, positiveMarginCents: marginAvailable ? Number(positive) : null, negativeMarginCents: marginAvailable ? Number(negative) : null, costedPaidOrders: costed, totalPaidOrders: totalPaid, missingCostOrders: missingCost, excludedOrders: excludedMargin, reason: marginReason };
  const reason = !data.paid || !data.refunds ? 'Recorded payment or refund data is unavailable.' : data.truncated ? 'This report exceeds the supported payment cohort size; financial totals are unavailable rather than truncated.' : undatedPaid || undatedRefunds ? 'Some recorded payments or refunds have no usable date. Their reporting periods cannot be established.' : invalid || overflow ? 'Some financial values cannot be reconciled as exact USD cents. Review the source financial data.' : '';
  result.financials = financialReady ? { available: true, reason: '', grossReceiptsCents: Number(gross), paidRevenueCents: Number(revenue), refundsCents: Number(refunds), netReceiptsCents: Number(gross - refunds), margin: marginData } : moneyUnavailable(reason, marginData);
  result.financials.quality = { excludedNonUsdRecords: excludedCurrency, undatedPaidOrders: undatedPaid, undatedRefunds, invalidAmounts: invalid, reportLimitReached: !!data.truncated };
  for (const day of daily) {
    day.paidRevenueCents = financialReady ? Number(dailyRevenue.get(day.date) || 0n) : null;
    day.refundsCents = financialReady ? Number(dailyRefunds.get(day.date) || 0n) : null;
    day.knownCostMarginCents = marginAvailable && dailyMargin.has(day.date) ? Number(dailyMargin.get(day.date)) : null;
  }
  return result;
}

function delta(current, previous) {
  if (!Number.isSafeInteger(current) || !Number.isSafeInteger(previous)) return { current: current ?? null, previous: previous ?? null, change: null, percent: null };
  const change = BigInt(current) - BigInt(previous);
  return { current, previous, change: numberCents(change), percent: previous === 0 ? null : Math.round((current - previous) / Math.abs(previous) * 1000) / 10 };
}

async function assignedOrderSnapshot(env, user) {
  let assigned;
  try { assigned = await all(env.OPS, `SELECT record_id,assigned_to,updated_at FROM record_state WHERE module='orders' AND assigned_to=? ORDER BY record_id LIMIT ${MAX_ASSIGNED_ORDERS + 1}`, [user.id]); }
  catch { problem('Your current order assignments could not be verified. Reload after the connection is restored.', 503, 'DASHBOARD_SCOPE_UNAVAILABLE'); }
  if (assigned.length > MAX_ASSIGNED_ORDERS) problem('Your assigned-order report exceeds the supported size. No partial financial totals have been returned.', 503, 'DASHBOARD_SCOPE_LIMIT');
  return assigned.map(row => ({ id: String(row.record_id), owner: String(row.assigned_to), updatedAt: String(row.updated_at || '') }));
}

export async function getDashboardMetrics(env, user, { period = 'this_month', now = Date.now() } = {}) {
  actor(user);
  if (!['this_month', 'last_month'].includes(period)) problem('Choose This month or Last month.');
  const windows = reportingPeriods(now), financialAccess = true, own = rank(user) < 3;
  const assigned = own ? await assignedOrderSnapshot(env, user) : null;
  const assignedSourceIds = assigned?.filter(row => !/^manual-(?:order|lead):/i.test(row.id)).map(row => row.id) || [];
  const scopeValues = own ? [JSON.stringify(assignedSourceIds)] : [];
  const shared = [windows.comparisonPreviousTo, windows.previous.from, windows.asOf];
  const reads = await Promise.allSettled([
    all(env.READ, sourceCountSQL(own), [...shared, ...scopeValues]),
    all(env.OPS, manualCountSQL(own), [windows.comparisonPreviousTo, ...(own ? [user.id] : []), windows.previous.from, windows.asOf]),
    ...(financialAccess ? [all(env.READ, paidOrdersSQL(own), [windows.comparisonPreviousTo, windows.asOf, windows.previous.from, windows.asOf, ...scopeValues]), all(env.READ, refundCashSQL(own), [...shared, ...scopeValues])] : []),
  ]);
  const resultOf = index => reads[index]?.status === 'fulfilled' ? reads[index].value : null;
  const paid = financialAccess ? resultOf(2) : null;
  const data = { source: resultOf(0), manual: resultOf(1), paid, refunds: financialAccess ? resultOf(3) : null, financialAccess, costs: null, costStorageReady: false, truncated: (paid?.length || 0) > MAX_PAID_ORDERS };
  if (financialAccess) {
    try {
      const ids = (paid || []).map(row => row.id);
      const costs = await all(env.OPS, `SELECT order_id,currency,CAST(purchase_cents AS TEXT) AS purchase_cents,CAST(shipping_cents AS TEXT) AS shipping_cents,CAST(other_cents AS TEXT) AS other_cents FROM ops_order_costs WHERE order_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)]);
      data.costs = new Map(costs.map(row => [row.order_id, row])); data.costStorageReady = true;
    } catch { data.costs = new Map(); }
  }
  const current = summarizeMonth(windows.current, data, { isPartial: true, calendarEnd: windows.current.calendarEnd });
  const previous = summarizeMonth(windows.previous, data);
  const comparablePrevious = summarizeMonth({ ...windows.previous, to: windows.comparisonPreviousTo }, data, { comparable: true, isPartial: windows.comparisonPreviousTo !== windows.previous.to });
  const comparison = { basis: 'month_to_date_same_elapsed_date_time', note: `This month to date compared with last month through the same local day and time in ${windows.timezone}, capped at the prior month end. The separate Last month view shows its full calendar month.`, current, previous: comparablePrevious,
    deltas: { sourceOrders: delta(current.source.orders.total, comparablePrevious.source.orders.total), manualOrders: delta(current.manual.orders.total, comparablePrevious.manual.orders.total), paidRevenueCents: delta(current.financials?.paidRevenueCents, comparablePrevious.financials?.paidRevenueCents), knownCostMarginCents: delta(current.financials?.margin?.amountCents, comparablePrevious.financials?.margin?.amountCents) } };
  if (own && JSON.stringify(await assignedOrderSnapshot(env, user)) !== JSON.stringify(assigned)) problem('Your order assignments changed while this report was loading. Reload to see your current assigned orders.', 409, 'DASHBOARD_SCOPE_CHANGED');
  return { ok: true, asOf: windows.asOf, timezone: windows.timezone, currency: 'USD', selectedPeriod: period, scope: own ? 'assigned_to_you' : 'business', scopeLabel: own ? 'Your currently assigned orders' : 'Business-wide orders', canViewFinancials: financialAccess, manualScope: own ? 'assigned_to_you' : 'all_manual_records', costTracking: { canManage: !own, storageReady: data.costStorageReady }, current, previous, comparison,
    definitions: [
      'Sales and staff reports include only source orders and manual orders currently assigned to that account in the operations workspace. Manager/admin reports cover the business. Assignment changes invalidate a limited-role report while it is loading.',
      'Order counts use the source creation date and current source status. New includes pending; in progress includes paid, processing and shipped; completed means delivered or completed. These are current statuses, not historical status snapshots.',
      'Manual operations orders are separate, unpaid records. Their workflow outcomes do not collect payment or establish source-commerce delivery. Limited-access staff see only manual orders currently assigned to them.',
      'Paid revenue uses recorded paid_at timestamps and USD order totals excluding sales tax, including customer shipping charges. Gross receipts include tax. These are recorded application amounts, not bank settlement statements.',
      'Refund totals use refund ledger creation dates and include tax. Net receipts subtract those dated refunds from gross receipts; net receipts are not profit.',
      'Known-cost order margin uses the paid-order cohort, current explicitly entered purchase/outbound-shipping/other direct costs, and its refunds through the report as-of time. Refunded sales tax is excluded; unknown costs and incomplete refund tax allocations are excluded, never assumed zero.',
      'Current catalog product costs are not historical order costs. Known-cost margin excludes company overhead and is not company net profit. Negative margin values are signed losses.',
      'The source currently has no captured per-order purchase cost ledger. Actual cost entries are manager/admin declarations in OPS, with revision history; they do not alter source orders or execute a payment.',
    ] };
}
