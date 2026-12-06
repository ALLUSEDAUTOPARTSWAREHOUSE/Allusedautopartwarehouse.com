import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { getDashboardMetrics, getOrderCosts, saveOrderCosts, getCostRequest } from '../src/dashboard-metrics.js';

const MANAGER = { id: 'manager-fixture', role: 'manager', name: 'Fixture Manager', is_active: 1 };
const ADMIN = { id: 'admin-fixture', role: 'admin', name: 'Fixture Admin', is_active: 1 };
const SALES = { id: 'sales-fixture', role: 'sales', is_active: 1 };
const NOW = '2026-11-15T12:00:00.000Z';
const costInput = changes => ({ requestId: crypto.randomUUID(), expectedRevision: 0, purchaseCents: 6000, shippingCents: 500, otherCents: 100, note: 'Actual invoice amounts', ...changes });

function fixture(t) {
  const source = new DatabaseSync(':memory:'), ops = new DatabaseSync(':memory:');
  t.after(() => { source.close(); ops.close(); });
  source.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,currency TEXT NOT NULL DEFAULT 'USD',status TEXT NOT NULL DEFAULT 'pending',payment_status TEXT NOT NULL DEFAULT 'unpaid',created_at TEXT,paid_at TEXT,subtotal_cents INTEGER NOT NULL DEFAULT 0,shipping_cents INTEGER NOT NULL DEFAULT 0,tax_cents INTEGER NOT NULL DEFAULT 0,total_cents INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE refunds(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,amount_cents INTEGER NOT NULL,tax_cents INTEGER NOT NULL DEFAULT 0,parts_cents INTEGER NOT NULL DEFAULT 0,shipping_cents INTEGER NOT NULL DEFAULT 0,fee_cents INTEGER NOT NULL DEFAULT 0,return_shipping_cents INTEGER NOT NULL DEFAULT 0,created_at TEXT);
    CREATE TABLE products(id TEXT PRIMARY KEY,cost_cents INTEGER);
    INSERT INTO products VALUES('mutable-catalog-fixture',999999999);`);
  ops.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  ops.exec(readFileSync(new URL('../manual-records-schema.sql', import.meta.url), 'utf8'));
  ops.exec(readFileSync(new URL('../dashboard-schema.sql', import.meta.url), 'utf8'));
  const calls = [], state = { failAudit: false, failReceipt: false, loseAcknowledgment: false, blockReceipts: false, blockAfterCommit: false, beforeBatch: null, afterRead: null };
  function binding(database, name) {
    return {
      prepare(query) {
        function bound(values) {
          const record = () => {
            calls.push({ name, query, values });
            if (name === 'READ' && !/^\s*SELECT\b/i.test(query)) throw new Error('Source writes are forbidden in this fixture');
            if (state.blockReceipts && /SELECT[\s\S]*FROM ops_order_cost_events/i.test(query)) throw new Error('Receipt fixture unavailable');
          };
          const run = () => {
            record();
            if (state.failAudit && /INSERT INTO events\b/.test(query)) throw new Error('Audit fixture unavailable');
            if (state.failReceipt && /INSERT INTO ops_order_cost_events\b/.test(query)) throw new Error('Receipt fixture unavailable');
            return { success: true, meta: { changes: database.prepare(query).run(...values).changes } };
          };
          return {
            bind: (...args) => bound(args),
            async first() { record(); return database.prepare(query).get(...values) || null; },
            async all() { record(); const results = database.prepare(query).all(...values); if (state.afterRead) state.afterRead(name, query); return { results }; },
            async run() { return run(); },
            _run: run,
          };
        }
        return bound([]);
      },
      async batch(statements) {
        if (name !== 'OPS') throw new Error('Source batches are forbidden');
        if (state.beforeBatch) { const callback = state.beforeBatch; state.beforeBatch = null; await callback(); }
        database.exec('BEGIN IMMEDIATE');
        let results;
        try { results = statements.map(statement => statement._run()); database.exec('COMMIT'); }
        catch (error) { database.exec('ROLLBACK'); throw error; }
        if (state.blockAfterCommit) state.blockReceipts = true;
        if (state.loseAcknowledgment) { state.loseAcknowledgment = false; throw new Error('Lost fixture response after commit'); }
        return results;
      },
    };
  }
  const env = { READ: binding(source, 'READ'), OPS: binding(ops, 'OPS') };
  function insert(db, table, record) {
    const keys = Object.keys(record);
    db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...Object.values(record));
  }
  const order = (id, changes = {}) => insert(source, 'orders', { id, status: 'paid', payment_status: 'paid', created_at: '2026-11-05 10:00:00', paid_at: '2026-11-05 10:05:00', subtotal_cents: 10000, shipping_cents: 1000, tax_cents: 1100, total_cents: 12100, ...changes });
  const refund = (orderId, changes = {}) => insert(source, 'refunds', { id: crypto.randomUUID(), order_id: orderId, amount_cents: 2200, tax_cents: 200, parts_cents: 2000, created_at: '2026-11-06 10:00:00', ...changes });
  const manual = (assignedTo, changes = {}) => {
    const id = 'manual-order:' + crypto.randomUUID(), createdAt = changes.created_at || '2026-11-05T10:00:00.000Z';
    insert(ops, 'ops_manual_records', { id, module: 'orders', request_id: crypto.randomUUID(), actor_id: ADMIN.id, actor_name: 'Fixture', actor_role: 'admin', payload_hash: 'a'.repeat(64), record_json: JSON.stringify({ id, origin: 'manual', status: 'new', payment_status: 'unpaid' }), items_json: '[]', receipt_json: '{}', created_at: createdAt, updated_at: createdAt });
    insert(ops, 'record_state', { module: 'orders', record_id: id, assigned_to: assignedTo, assigned_name: 'Fixture', status: changes.status || 'unreviewed' });
    return id;
  };
  const counts = () => Object.fromEntries(['ops_order_costs','ops_order_cost_events','events'].map(table => [table, ops.prepare(`SELECT count(*) AS n FROM ${table}`).get().n]));
  const save = (id, input = costInput(), user = MANAGER, options) => saveOrderCosts(env, user, id, input, options);
  const assign = (id, userId) => ops.prepare("INSERT INTO record_state(module,record_id,assigned_to,assigned_name,status) VALUES('orders',?,?,'Fixture','unreviewed') ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to,updated_at='2026-11-15T12:00:01.000Z'").run(id, userId);
  return { source, ops, env, calls, state, order, refund, manual, counts, save, assign };
}

test('only managers/admins can enter costs or retrieve cost receipts; unauthorized actors cause no reads', async t => {
  const f = fixture(t);
  for (const user of [null, SALES, { ...SALES, role: 'staff' }, { ...MANAGER, is_active: 0 }, { ...MANAGER, role: 'constructor' }]) {
    await assert.rejects(f.save('source-fixture', costInput(), user), error => [401, 403].includes(error.status));
    await assert.rejects(getOrderCosts(f.env, user, 'source-fixture'), error => [401, 403].includes(error.status));
    await assert.rejects(getCostRequest(f.env, user, crypto.randomUUID()), error => [401, 403].includes(error.status));
  }
  assert.equal(f.calls.length, 0);
});

test('all three actual costs are explicit nonnegative safe integers; invalid entries never write', async t => {
  const f = fixture(t); f.order('source-fixture');
  for (const changes of [{ purchaseCents: undefined }, { shippingCents: undefined }, { otherCents: undefined }, { purchaseCents: -1 }, { shippingCents: 1.5 }, { otherCents: '0' }, { purchaseCents: Number.MAX_SAFE_INTEGER, shippingCents: 1 }, { expectedRevision: -1 }, { requestId: 'not-a-reference' }, { note: 'x'.repeat(2001) }, { estimatedCost: 1 }]) {
    await assert.rejects(f.save('source-fixture', costInput(changes)), error => error.status === 400);
  }
  assert.deepEqual(f.counts(), { ops_order_costs: 0, ops_order_cost_events: 0, events: 0 });
  const saved = await f.save('source-fixture', costInput({ purchaseCents: 0, shippingCents: 0, otherCents: 0 }));
  assert.equal(saved.cost.totalCents, 0, 'explicit zero is a recorded actual value');
});

test('cost entry verifies a source USD order and never changes source-commerce records', async t => {
  const f = fixture(t); f.order('usd-fixture'); f.order('eur-fixture', { currency: 'EUR' });
  await assert.rejects(f.save('missing-fixture'), error => error.code === 'SOURCE_ORDER_NOT_FOUND');
  await assert.rejects(f.save('eur-fixture'), error => error.code === 'UNSUPPORTED_ORDER_CURRENCY');
  await assert.rejects(f.save('manual-order:' + crypto.randomUUID()), error => error.code === 'INVALID_COST_ORDER');
  const before = f.source.prepare('SELECT * FROM orders ORDER BY id').all();
  const saved = await f.save('usd-fixture');
  assert.equal(saved.cost.revision, 1); assert.equal(saved.cost.totalCents, 6600);
  assert.deepEqual(f.source.prepare('SELECT * FROM orders ORDER BY id').all(), before);
  assert.ok(f.calls.filter(call => call.name === 'READ').every(call => /^SELECT\b/.test(call.query)));
  assert.deepEqual(f.counts(), { ops_order_costs: 1, ops_order_cost_events: 1, events: 1 });
  assert.doesNotMatch(JSON.stringify(saved), /customer|email|updated_by|actor_id|Fixture Manager/);
});

test('cost read returns revision zero for unknown costs, then the exact saved revision and values', async t => {
  const f = fixture(t); f.order('source-fixture');
  const empty = await getOrderCosts(f.env, MANAGER, 'source-fixture');
  assert.equal(empty.revision, 0); assert.equal(empty.cost, null); assert.equal(empty.storageReady, true);
  const saved = await f.save('source-fixture');
  const current = await getOrderCosts(f.env, ADMIN, 'source-fixture');
  assert.deepEqual(current.cost, saved.cost); assert.equal(current.revision, 1);
});

test('idempotent receipts bind actor, order and payload and return a newer current revision separately', async t => {
  const f = fixture(t); f.order('source-fixture');
  const input = costInput(), first = await f.save('source-fixture', input);
  await f.save('source-fixture', costInput({ expectedRevision: 1, purchaseCents: 7000 }));
  const duplicate = await f.save('source-fixture', input);
  assert.equal(duplicate.duplicate, true); assert.deepEqual(duplicate.cost, first.cost);
  assert.equal(duplicate.currentCost.revision, 2); assert.equal(duplicate.currentCost.purchaseCents, 7000);
  await assert.rejects(f.save('source-fixture', { ...input, purchaseCents: 99 }), error => error.code === 'COST_REQUEST_CONFLICT');
  await assert.rejects(f.save('source-fixture', input, ADMIN), error => error.code === 'COST_REQUEST_CONFLICT');
  await assert.rejects(getCostRequest(f.env, ADMIN, input.requestId), error => error.code === 'COST_REQUEST_NOT_FOUND');
  const receipt = await getCostRequest(f.env, MANAGER, input.requestId);
  assert.equal(receipt.cost.revision, 1); assert.equal(receipt.currentCost.revision, 2);
  assert.deepEqual(f.counts(), { ops_order_costs: 1, ops_order_cost_events: 2, events: 2 });
});

test('optimistic revision checks are enforced inside the transaction after the initial read', async t => {
  const f = fixture(t); f.order('source-fixture');
  f.state.beforeBatch = () => f.save('source-fixture', costInput({ purchaseCents: 7777 }), ADMIN);
  await assert.rejects(f.save('source-fixture'), error => error.code === 'COST_REVISION_CONFLICT');
  assert.equal((await getOrderCosts(f.env, MANAGER, 'source-fixture')).cost.purchaseCents, 7777);
  assert.deepEqual(f.counts(), { ops_order_costs: 1, ops_order_cost_events: 1, events: 1 });
});

test('concurrent same-reference saves produce one cost revision, receipt and audit event', async t => {
  const f = fixture(t); f.order('source-fixture'); const input = costInput();
  const replies = await Promise.all([f.save('source-fixture', input), f.save('source-fixture', input)]);
  assert.deepEqual(replies[0].cost, replies[1].cost);
  assert.deepEqual(f.counts(), { ops_order_costs: 1, ops_order_cost_events: 1, events: 1 });
});

test('receipt/audit failures roll back the cost update and lost acknowledgements recover by receipt', async t => {
  const f = fixture(t); f.order('source-fixture');
  for (const flag of ['failAudit','failReceipt']) {
    f.state[flag] = true;
    await assert.rejects(f.save('source-fixture'), error => error.code === 'COST_STORAGE_UNAVAILABLE');
    assert.deepEqual(f.counts(), { ops_order_costs: 0, ops_order_cost_events: 0, events: 0 });
    f.state[flag] = false;
  }
  f.state.loseAcknowledgment = true;
  const input = costInput(), recovered = await f.save('source-fixture', input);
  assert.equal(recovered.duplicate, true); assert.equal(recovered.requestId, input.requestId);
  assert.deepEqual(f.counts(), { ops_order_costs: 1, ops_order_cost_events: 1, events: 1 });
});

test('uncertain responses can be checked without writes, and session downgrades stop the commit', async t => {
  const f = fixture(t); f.order('source-fixture');
  await assert.rejects(f.save('source-fixture', costInput(), MANAGER, { verifySession: async () => SALES }), error => error.code === 'FORBIDDEN');
  assert.deepEqual(f.counts(), { ops_order_costs: 0, ops_order_cost_events: 0, events: 0 });
  f.state.blockAfterCommit = true; const input = costInput();
  await assert.rejects(f.save('source-fixture', input), error => error.code === 'COST_STORAGE_UNAVAILABLE');
  const before = f.counts(); f.state.blockReceipts = false; f.state.blockAfterCommit = false;
  const receipt = await getCostRequest(f.env, MANAGER, input.requestId);
  assert.equal(receipt.cost.revision, 1); assert.deepEqual(f.counts(), before);
});

test('Sales/staff finance includes only current assigned orders and exposes no order IDs or cost components', async t => {
  const f = fixture(t); f.order('owned-source-fixture'); f.order('other-private-order', { subtotal_cents: 8000000, shipping_cents: 500000, tax_cents: 250000, total_cents: 8750000 });
  f.order('unassigned-private-order'); f.assign('owned-source-fixture', SALES.id); f.assign('other-private-order', ADMIN.id);
  f.refund('owned-source-fixture'); f.refund('other-private-order', { amount_cents: 100000, parts_cents: 100000, tax_cents: 0 });
  await f.save('owned-source-fixture');
  const assigned = f.manual(SALES.id, { status: 'in_progress' }); f.manual(ADMIN.id); f.manual('');
  f.calls.length = 0;
  for (const role of ['sales','staff']) {
    const report = await getDashboardMetrics(f.env, { ...SALES, role }, { now: NOW });
    assert.equal(report.scope, 'assigned_to_you'); assert.equal(report.canViewFinancials, true); assert.equal(report.costTracking.canManage, false);
    assert.equal(report.current.source.orders.total, 1); assert.equal(report.current.manual.orders.total, 1);
    assert.equal(report.current.manual.workflow.inProgress, 1);
    assert.equal(report.current.financials.paidRevenueCents, 11000); assert.equal(report.current.financials.refundsCents, 2200);
    assert.equal(report.current.financials.margin.amountCents, 2400); assert.equal(report.current.financials.margin.totalPaidOrders, 1);
    assert.doesNotMatch(JSON.stringify(report), /owned-source-fixture|other-private-order|unassigned-private-order|purchaseCents|shippingCents|otherCents|8750000/);
  }
  assert.ok(f.calls.filter(call => call.name === 'READ').every(call => /o\.id IN \(SELECT value FROM json_each\(\?\)\)/.test(call.query)));
  f.ops.prepare('UPDATE record_state SET assigned_to=? WHERE record_id=?').run(ADMIN.id, assigned);
  assert.equal((await getDashboardMetrics(f.env, SALES, { now: NOW })).current.manual.orders.total, 0);
  const business = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.equal(business.scope, 'business'); assert.equal(business.costTracking.canManage, true); assert.equal(business.current.source.orders.total, 3);
});

test('unassigned and other-owner financial problems cannot leak into a personal report', async t => {
  const f = fixture(t); f.order('owned'); f.assign('owned', SALES.id);
  f.order('private-undated', { paid_at: null }); f.assign('private-undated', ADMIN.id);
  f.refund('private-undated', { created_at: null });
  const report = await getDashboardMetrics(f.env, SALES, { now: NOW });
  assert.equal(report.current.financials.available, true);
  assert.equal(report.current.financials.quality.undatedPaidOrders, 0);
  assert.equal(report.current.financials.quality.undatedRefunds, 0);
  assert.equal(report.current.financials.paidRevenueCents, 11000);
});

test('personal metrics fail closed when reassignment occurs during the source or cost reads', async t => {
  const f = fixture(t); f.order('owned'); f.assign('owned', SALES.id); await f.save('owned');
  for (const trigger of ['FROM orders o','FROM ops_order_costs WHERE']) {
    f.assign('owned', SALES.id);
    f.state.afterRead = (_name, query) => { if (query.includes(trigger)) { f.state.afterRead = null; f.assign('owned', ADMIN.id); } };
    await assert.rejects(getDashboardMetrics(f.env, SALES, { now: NOW }), error => error.dashboard === true && error.code === 'DASHBOARD_SCOPE_CHANGED' && error.status === 409);
  }
  f.state.afterRead = null;
  const report = await getDashboardMetrics(f.env, SALES, { now: NOW });
  assert.equal(report.current.source.orders.total, 0); assert.equal(report.current.financials.paidRevenueCents, 0);
});

test('missing or oversized assignment snapshots never fall back to global staff finance', async t => {
  const f = fixture(t); f.order('private');
  f.ops.exec('BEGIN');
  for (let index = 0; index < 5001; index++) f.assign('assigned-fixture-' + index, SALES.id);
  f.ops.exec('COMMIT'); f.calls.length = 0;
  await assert.rejects(getDashboardMetrics(f.env, SALES, { now: NOW }), error => error.code === 'DASHBOARD_SCOPE_LIMIT');
  assert.ok(f.calls.every(call => call.name === 'OPS'));
  f.ops.exec('DROP TABLE record_state'); f.calls.length = 0;
  await assert.rejects(getDashboardMetrics(f.env, SALES, { now: NOW }), error => error.code === 'DASHBOARD_SCOPE_UNAVAILABLE');
  assert.ok(f.calls.every(call => call.name === 'OPS'));
});

test('source statuses and manual workflow outcomes stay distinct and all source status buckets reconcile', async t => {
  const f = fixture(t);
  for (const status of ['new','pending','paid','processing','shipped','delivered','completed','cancelled','refunded','unexpected']) f.order('source-' + status, { status, payment_status: 'unpaid', paid_at: null });
  f.manual(MANAGER.id, { status: 'closed' });
  const report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.deepEqual(report.current.source.orders, { total: 10, new: 2, inProgress: 3, completed: 2, cancelled: 1, refunded: 1, other: 1 });
  assert.deepEqual(report.current.manual.orders, { total: 1, unpaid: 1 });
  assert.equal(report.current.manual.workflow.closed, 1);
  assert.equal(report.current.financials.paidRevenueCents, 0);
});

test('India calendar boundaries, future exclusions and prior same-day comparisons use exact instants', async t => {
  const f = fixture(t);
  f.order('prior-last-millisecond', { created_at: '2026-10-31T18:29:59.999Z', paid_at: null, payment_status: 'unpaid' });
  f.order('current-first-millisecond', { created_at: '2026-10-31T18:30:00.000Z', paid_at: null, payment_status: 'unpaid' });
  f.order('prior-comparable', { created_at: '2026-10-15T11:59:59.999Z', paid_at: null, payment_status: 'unpaid' });
  f.order('prior-after-comparable', { created_at: '2026-10-15T12:00:00.000Z', paid_at: null, payment_status: 'unpaid' });
  f.order('future', { created_at: '2026-11-15T12:00:00.000Z', paid_at: null, payment_status: 'unpaid' });
  const report = await getDashboardMetrics(f.env, MANAGER, { now: NOW, period: 'last_month' });
  assert.equal(report.selectedPeriod, 'last_month'); assert.equal(report.timezone, 'Asia/Kolkata');
  assert.equal(report.current.source.orders.total, 1); assert.equal(report.previous.source.orders.total, 3);
  assert.equal(report.comparison.previous.source.orders.total, 1);
  assert.equal(report.current.daily.at(-1).date, '2026-11-15');
  assert.equal(report.previous.daily.length, 31);
  assert.equal(report.current.startAt, '2026-10-31T18:30:00.000Z');
  assert.equal(report.current.throughAt, NOW);
  assert.equal(report.current.endAt, '2026-11-30T18:30:00.000Z');
});

test('known-cost margin uses exact cents, excludes tax, includes shipping income and never uses catalog costs', async t => {
  const f = fixture(t);
  f.order('gain'); f.refund('gain'); await f.save('gain');
  f.order('loss', { subtotal_cents: 5000, shipping_cents: 0, tax_cents: 500, total_cents: 5500 });
  await f.save('loss', costInput({ purchaseCents: 7000, shippingCents: 0, otherCents: 0 }));
  f.order('unknown', { subtotal_cents: 8000, shipping_cents: 2000, tax_cents: 1000, total_cents: 11000 });
  const report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  const money = report.current.financials;
  assert.equal(money.available, true);
  assert.equal(money.grossReceiptsCents, 28600); assert.equal(money.paidRevenueCents, 26000);
  assert.equal(money.refundsCents, 2200); assert.equal(money.netReceiptsCents, 26400);
  assert.equal(money.margin.amountCents, 400); assert.equal(money.margin.positiveMarginCents, 2400); assert.equal(money.margin.negativeMarginCents, -2000);
  assert.equal(money.margin.costedPaidOrders, 2); assert.equal(money.margin.totalPaidOrders, 3); assert.equal(money.margin.missingCostOrders, 1);
  assert.equal(report.current.daily.find(day => day.date === '2026-11-05').knownCostMarginCents, 400);
  assert.ok(f.calls.every(call => !/FROM products|JOIN products/.test(call.query)));
});

test('no attributable costs produce unavailable profit with coverage, not a zero profit claim', async t => {
  const f = fixture(t); f.order('unknown');
  const money = (await getDashboardMetrics(f.env, MANAGER, { now: NOW })).current.financials;
  assert.equal(money.available, true); assert.equal(money.margin.available, false); assert.equal(money.margin.amountCents, null);
  assert.equal(money.margin.totalPaidOrders, 1); assert.equal(money.margin.costedPaidOrders, 0); assert.equal(money.margin.missingCostOrders, 1);
});

test('prior paid-order margin includes its later refunds through as-of, separately from refund cash month', async t => {
  const f = fixture(t);
  f.order('prior', { created_at: '2026-10-10 10:00:00', paid_at: '2026-10-10 10:05:00', subtotal_cents: 20000, shipping_cents: 0, tax_cents: 2000, total_cents: 22000 });
  f.refund('prior', { amount_cents: 11000, parts_cents: 10000, tax_cents: 1000, created_at: '2026-11-02 10:00:00' });
  f.refund('prior', { amount_cents: 11000, parts_cents: 10000, tax_cents: 1000, created_at: '2026-11-20 10:00:00' });
  await f.save('prior', costInput({ purchaseCents: 12000, shippingCents: 0, otherCents: 0 }));
  const report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.equal(report.previous.financials.paidRevenueCents, 20000);
  assert.equal(report.previous.financials.refundsCents, 0);
  assert.equal(report.previous.financials.margin.amountCents, -2000);
  assert.equal(report.current.financials.refundsCents, 11000);
  assert.equal(report.current.financials.netReceiptsCents, -11000);
});

test('incomplete partial-refund tax allocations are excluded from margin; full refunds use the full original tax', async t => {
  const f = fixture(t);
  f.order('partial'); f.refund('partial', { amount_cents: 2000, parts_cents: 0, tax_cents: 0 }); await f.save('partial');
  f.order('full'); f.refund('full', { amount_cents: 12100, parts_cents: 0, tax_cents: 0 }); await f.save('full');
  const money = (await getDashboardMetrics(f.env, MANAGER, { now: NOW })).current.financials;
  assert.equal(money.refundsCents, 14100);
  assert.equal(money.margin.costedPaidOrders, 1); assert.equal(money.margin.excludedOrders, 1);
  assert.equal(money.margin.amountCents, -6600);
});

test('USD reporting excludes other currencies and invalid or overflowing cents become unavailable', async t => {
  const f = fixture(t); f.order('usd'); f.order('eur', { currency: 'EUR' });
  let money = (await getDashboardMetrics(f.env, MANAGER, { now: NOW })).current.financials;
  assert.equal(money.paidRevenueCents, 11000); assert.equal(money.quality.excludedNonUsdRecords, 1);
  f.source.prepare('UPDATE orders SET subtotal_cents=1.5 WHERE id=?').run('usd');
  money = (await getDashboardMetrics(f.env, MANAGER, { now: NOW })).current.financials;
  assert.equal(money.available, false); assert.equal(money.paidRevenueCents, null);
  f.source.prepare('UPDATE orders SET subtotal_cents=?,shipping_cents=0,tax_cents=0,total_cents=? WHERE id=?').run(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'usd');
  f.order('another', { subtotal_cents: 1, shipping_cents: 0, tax_cents: 0, total_cents: 1 });
  money = (await getDashboardMetrics(f.env, MANAGER, { now: NOW })).current.financials;
  assert.equal(money.available, false); assert.equal(money.grossReceiptsCents, null);
});

test('missing storage and undated financial records are reported as unavailable, never empty success', async t => {
  const f = fixture(t); f.order('source-fixture');
  f.ops.exec('DROP TABLE ops_order_costs; DROP TABLE ops_manual_records;');
  let report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.equal(report.current.manual.available, false); assert.equal(report.current.manual.orders.total, null);
  assert.equal(report.costTracking.storageReady, false); assert.equal(report.current.financials.margin.available, false);
  await assert.rejects(getOrderCosts(f.env, MANAGER, 'source-fixture'), error => error.code === 'COST_STORAGE_UNAVAILABLE');
  f.source.prepare('UPDATE orders SET paid_at=NULL').run();
  report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.equal(report.current.financials.available, false); assert.equal(report.current.financials.quality.undatedPaidOrders, 1);
  f.source.exec('DROP TABLE refunds');
  report = await getDashboardMetrics(f.env, MANAGER, { now: NOW });
  assert.equal(report.current.source.available, true); assert.equal(report.current.financials.available, false);
});

test('unknown periods and inactive/customer accounts are rejected before reporting queries', async t => {
  const f = fixture(t);
  await assert.rejects(getDashboardMetrics(f.env, MANAGER, { period: 'all', now: NOW }), error => error.status === 400);
  for (const user of [null, { ...SALES, role: 'customer' }, { ...SALES, is_active: false }]) await assert.rejects(getDashboardMetrics(f.env, user, { now: NOW }), error => [401, 403].includes(error.status));
  assert.equal(f.calls.length, 0);
});
