import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// The build inlines the requirements index; an empty list keeps the template executable here.
const html = readFileSync(new URL('../src/ui.html', import.meta.url), 'utf8').replace('__MASTER_REQUIREMENTS_DATA__', '[]');
const script = html.match(/<script nonce="__CSP_NONCE__">([\s\S]*?)<\/script>/)[1];
const prefix = script.slice(0, script.indexOf("document.addEventListener('click'"));

function harness(responder = () => ({ rows: [] }), storage = new Map()) {
  const nodes = new Map(), calls = [], navigations = [], notices = [];
  function node(key) {
    if (!nodes.has(key)) nodes.set(key, {
      innerHTML: '', textContent: '', children: [], style: {}, dataset: {}, isConnected: true,
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, removeAttribute() {}, addEventListener() {}, focus() {},
      querySelector: selector => node(key + ' ' + selector), querySelectorAll: () => [],
    });
    return nodes.get(key);
  }
  const context = vm.createContext({
    console, URLSearchParams, URL, Intl, Date, crypto: { randomUUID }, setTimeout, clearTimeout,
    document: { querySelector: node, querySelectorAll: () => [], body: { style: {} }, documentElement: { dataset: {} }, activeElement: null },
    CSS: { escape: String }, location: { hash: '#/admin/dashboard' }, history: { pushState() {} },
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    localStorage: { getItem: () => null },
    fetch: async (path, init) => {
      calls.push({ path, ...init });
      const reply = await responder(path, init, calls.length);
      if (reply instanceof Error) throw reply;
      return { status: reply?.__status || 200, ok: !reply?.__status || reply.__status < 400, json: async () => reply };
    },
  });
  vm.runInContext(prefix + `
    globalThis.ui = { S, MANUAL, MANUAL_STORE_KEY, manualOwner, manualValues, manualMoney,
      manualTotals, manualActionButton, manualAllowed, manualEmptyValues, manualReceiptMatches,
      initializeManualEntrySession, clearManualEntrySession, openManualForm, renderManualForm,
      beginManualSave, sendManualPending, captureManualField, changeManualItem,
      submitManualForm, renderRecords, renderOverview, renderRoute, normalizeRoute, routeHref,
      manualRequestSummary, manualAvailabilityNotice, manualPendingNotice,
      setNavigation(callback) { navigate = callback; }, setNotice(callback) { toast = callback; },
      setReviews(callback) { globalThis.renderReviewsWorkspace = callback; },
      setReviewsPause(callback) { globalThis.pauseReviewsWorkspaceView = callback; },
    };
  })();`, context);
  const ui = context.ui;
  ui.S.user = { id: 'fixture-sales', name: 'Fixture Sales', email: 'sales@example.invalid', role: 'sales' };
  ui.S.csrf = 'synthetic-csrf';
  ui.S.meta = {
    modules: ['leads','orders'].map(key => ({ key, label: key, canCreate: true, createMode: 'manual', canAssignOthers: false, columns: [{ key: 'id', label: 'ID' }, { key: 'status', label: 'Status' }], statuses: ['new'], writable: true })),
    teams: [], knowledge: { canManage: false }, reviews: { canRead: true },
  };
  ui.setNavigation(route => { navigations.push(route); });
  ui.setNotice((message, error) => notices.push({ message, error }));
  return { ui, node, context, calls, storage, navigations, notices };
}

const lead = (extra = {}) => ({ name: 'Fixture Customer', email: 'CUSTOMER@example.invalid ', phone: '', partDescription: 'Engine request; fitment unconfirmed.', assignedTo: 'fixture-sales', ...extra });
const order = (extra = {}) => ({ customerName: 'Fixture Customer', email: 'customer@example.invalid', phone: '', items: [{ name: 'Fixture engine', sku: 'FIXTURE-ENGINE', quantity: 3, unitPrice: '0.10' }], shippingAmount: '0.20', taxAmount: '0.01', assignedTo: 'fixture-sales', ...extra });

function receipt(module, payload, extra = {}) {
  const recordId = (module === 'leads' ? 'manual-lead:' : 'manual-order:') + payload.requestId;
  return {
    ok: true, requestId: payload.requestId, module, recordId, origin: 'manual', storage: 'operations',
    record: { id: recordId, origin: 'manual', storage: 'operations', status: 'new', ...(module === 'orders' ? { payment_status: 'unpaid', currency: 'USD' } : {}) },
    values: payload.values, createdAt: '2026-11-28T12:00:00.000Z',
    createdBy: { id: 'fixture-sales', name: 'Fixture Sales', role: 'sales' },
    message: 'Saved in operations.', ...extra,
  };
}

const data = value => JSON.parse(JSON.stringify(value));

test('opening and typing a lead form never creates a record; role-bound assignment is visible', async () => {
  const { ui, calls, node } = harness();
  await ui.openManualForm('leads');
  assert.equal(calls.length, 0);
  assert.match(node('#modal-host').innerHTML, /Create lead manually/);
  assert.match(node('#modal-host').innerHTML, /Save lead manually/);
  assert.match(node('#modal-host').innerHTML, />Cancel<\/button>/);
  assert.match(node('#modal-host').innerHTML, /Another owner cannot be selected/);
  assert.doesNotMatch(node('#modal-host').innerHTML, /<select id="manual-assignedTo"/);
  ui.captureManualField({ dataset: { manualField: 'name' }, value: 'Fixture Contact' });
  assert.equal(ui.MANUAL.active.values.name, 'Fixture Contact');
  assert.equal(calls.length, 0);
});

test('Sales submission reads current form values when browser autofill has not fired input events', async () => {
  const { ui, calls, node, navigations } = harness((_path, init) => receipt('leads', JSON.parse(init.body)));
  await ui.openManualForm('leads');
  node('#manual-create-form').querySelectorAll = () => [
    { dataset: { manualField: 'name' }, value: 'Autofilled Customer' },
    { dataset: { manualField: 'email' }, value: 'AUTOFILL@example.invalid' },
    { dataset: { manualField: 'partDescription' }, value: 'Requested replacement transmission' },
    { dataset: { manualField: 'assignedTo' }, value: 'someone-else' },
  ];
  assert.equal(ui.MANUAL.active.values.name, '', 'autofill does not need to emit an input event');
  await ui.submitManualForm(ui.MANUAL.active);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0].body);
  assert.equal(sent.values.name, 'Autofilled Customer');
  assert.equal(sent.values.email, 'autofill@example.invalid');
  assert.equal(sent.values.assignedTo, 'fixture-sales', 'current DOM values cannot widen Sales assignment');
  assert.equal(navigations.length, 1);
});

test('adding an order line preserves current autofilled fields and expanded delivery details', async () => {
  const { ui, node, calls } = harness();
  await ui.openManualForm('orders');
  const form = node('#manual-create-form');
  form.querySelectorAll = () => [
    { dataset: { manualField: 'customerName' }, value: 'Autofilled Customer' },
    { dataset: { manualField: 'shipLine1' }, value: '123 Fixture Street' },
    { dataset: { manualField: 'shippingAmount' }, value: '12.50' },
    { dataset: { manualItem: '0', itemField: 'name' }, value: 'Original transmission' },
    { dataset: { manualItem: '0', itemField: 'quantity' }, value: '2' },
    { dataset: { manualItem: '0', itemField: 'unitPrice' }, value: '149.95' },
  ];
  form.querySelector = selector => selector === '.manual-address' ? { open: true } : null;
  ui.changeManualItem('add');
  assert.equal(ui.MANUAL.active.values.customerName, 'Autofilled Customer');
  assert.equal(ui.MANUAL.active.values.shipLine1, '123 Fixture Street');
  assert.equal(ui.MANUAL.active.values.items[0].name, 'Original transmission');
  assert.equal(ui.MANUAL.active.values.items[0].quantity, '2');
  assert.equal(ui.MANUAL.active.values.items[0].unitPrice, '149.95');
  assert.equal(ui.MANUAL.active.values.items.length, 2);
  assert.match(node('#modal-host').innerHTML, /<details class="manual-address" open>/);
  assert.equal(calls.length, 0);
});

test('manager validation recovery preserves the selected owner while its temporary control is disabled', async () => {
  const { ui, node, calls } = harness(path => path === '/api/team'
    ? { rows: [{ id: 'active-owner', name: 'Active Owner', role: 'sales', is_active: 1 }] }
    : { __status: 400, code: 'INVALID_MANUAL_RECORD', error: 'Please correct customer details.' });
  ui.S.user = { id: 'fixture-manager', name: 'Fixture Manager', role: 'manager' };
  ui.S.meta.modules[0].canAssignOthers = true;
  node('#manual-create-form').querySelectorAll = () => [
    { disabled: true, dataset: { manualField: 'assignedTo' }, value: '' },
  ];
  await ui.beginManualSave('leads', lead({ assignedTo: 'active-owner' }));
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0].body).values.assignedTo, 'active-owner');
  assert.equal(ui.MANUAL.active.values.assignedTo, 'active-owner');
  assert.equal(ui.MANUAL.active.teamLoading, false);
  assert.match(node('#modal-host').innerHTML, /value="active-owner" selected/);
});

test('manual order amount fields start blank and the form makes unpaid/internal boundaries explicit', async () => {
  const { ui, node, calls } = harness();
  await ui.openManualForm('orders');
  const markup = node('#modal-host').innerHTML;
  assert.match(markup, /Payment status: Unpaid/);
  assert.match(markup, /Currency: USD/);
  assert.match(markup, /id="manual-item-0-unitPrice"[^>]*value=""/);
  assert.match(markup, /id="manual-shippingAmount"[^>]*value=""/);
  assert.match(markup, /id="manual-taxAmount"[^>]*value=""/);
  assert.match(markup, /Payment, stock reservation and customer-portal order creation are not completed/);
  assert.match(markup, /saved total is recalculated/);
  assert.doesNotMatch(markup, /name="(?:card|cvv|expiry)|Payment status: Paid/);
  assert.equal(calls.length, 0);
});

test('client validation normalizes only confirmed contract fields', () => {
  const { ui } = harness();
  const normalized = ui.manualValues('leads', lead({ phone: ' +1 (312) 555-0190 ', year: ' 2014 ', vin: ' 1a2bcdefg3h456789 ', note: ' exact note ' }));
  assert.equal(normalized.email, 'customer@example.invalid');
  assert.equal(normalized.phone, '+1 (312) 555-0190');
  assert.equal(normalized.year, '2014');
  assert.equal(normalized.vin, '1A2BCDEFG3H456789');
  assert.equal(normalized.note, 'exact note');
  assert.equal(normalized.model, '');
  for (const invalid of [lead({ email: '', phone: '' }), lead({ year: '1899' }), lead({ vin: 'INVALIDVIN' }), lead({ phone: 'call me later' }), lead({ phone: '123/4567' }), lead({ phone: '1'.repeat(41) }), lead({ status: 'paid' })]) {
    assert.throws(() => ui.manualValues('leads', invalid));
  }
});

test('order totals use exact cents, reject free/invalid prices and require deliberate shipping/tax', () => {
  const { ui } = harness();
  const values = ui.manualValues('orders', order());
  assert.deepEqual(data(ui.manualTotals(values)), { subtotal: 30, shipping: 20, tax: 1, total: 51 });
  assert.throws(() => ui.manualValues('orders', order({ shippingAmount: '' })));
  assert.throws(() => ui.manualValues('orders', order({ taxAmount: '-1' })));
  assert.throws(() => ui.manualValues('orders', order({ items: [{ name: 'Engine', quantity: 1, unitPrice: '0' }] })));
  assert.throws(() => ui.manualValues('orders', order({ items: [{ name: 'Engine', quantity: 2, unitPrice: '99999999.99' }] })));
  assert.throws(() => ui.manualValues('orders', order({ items: [{ name: 'Engine', quantity: 1.5, unitPrice: '5' }] })));
  assert.equal(ui.manualTotals(ui.manualEmptyValues('orders')), null);
});

test('server metadata disables unavailable creation and self-assignment cannot be widened client-side', async () => {
  const { ui, calls } = harness();
  ui.S.meta.modules[0].canCreate = false;
  assert.match(ui.manualActionButton('leads'), /disabled aria-describedby/);
  await assert.rejects(ui.beginManualSave('leads', lead()), /not enabled/);
  ui.S.meta.modules[0].canCreate = true;
  await assert.rejects(ui.beginManualSave('leads', lead({ assignedTo: 'other-agent' })), /only assign/);
  assert.equal(calls.length, 0);
});

test('a valid receipt clears pending state and opens the exact newly created record', async () => {
  const { ui, calls, storage, navigations, notices } = harness((_path, init) => receipt('leads', JSON.parse(init.body)));
  await ui.beginManualSave('leads', lead());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/api/records/leads/create');
  assert.equal(calls[0].headers['x-csrf-token'], 'synthetic-csrf');
  assert.equal(calls[0].credentials, 'same-origin');
  const sent = JSON.parse(calls[0].body);
  assert.match(sent.requestId, /^[a-f0-9-]{36}$/);
  assert.equal(sent.values.email, 'customer@example.invalid');
  assert.equal(ui.MANUAL.pending, null);
  assert.equal(storage.size, 0);
  assert.deepEqual(navigations, ['records/leads?period=all&scope=all&recordId=' + encodeURIComponent('manual-lead:' + sent.requestId)]);
  assert.match(notices[0].message, /No payment or customer message was sent/);
});

test('network uncertainty locks fields and exact retry reuses both request ID and payload', async () => {
  let n = 0;
  const { ui, calls, node, navigations } = harness((_path, init) => ++n === 1 ? new Error('Network interrupted') : receipt('orders', JSON.parse(init.body), { duplicate: true }));
  await ui.beginManualSave('orders', order());
  assert.equal(ui.MANUAL.pending.phase, 'uncertain');
  assert.match(node('#manual-pending-banner').innerHTML, /Review pending save/);
  assert.match(node('#modal-host').innerHTML, /Retry same request/);
  assert.doesNotMatch(node('#modal-host').innerHTML, /<input|<textarea|<select/);
  const pending = ui.MANUAL.pending;
  await ui.beginManualSave('leads', lead());
  assert.equal(calls.length, 1, 'new creation must be blocked while the order is uncertain');
  await ui.sendManualPending(pending);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body, calls[1].body);
  assert.equal(navigations.length, 1);
});

test('malformed or wrong-record success is not trusted and cannot silently start another creation', async () => {
  const { ui, calls, navigations } = harness((_path, init) => receipt('leads', JSON.parse(init.body), { recordId: 'source-record-1' }));
  await ui.beginManualSave('leads', lead());
  assert.equal(ui.MANUAL.pending.phase, 'uncertain');
  assert.equal(navigations.length, 0);
  await ui.beginManualSave('orders', order());
  assert.equal(calls.length, 1);
});

test('receipt verification binds actor, fields, identity and unpaid USD semantics', () => {
  const { ui } = harness();
  const values = ui.manualValues('orders', order());
  const pending = { module: 'orders', requestId: randomUUID() };
  pending.payload = { requestId: pending.requestId, values };
  const valid = receipt('orders', pending.payload);
  assert.equal(ui.manualReceiptMatches(valid, pending), true);
  const independentId = 'manual-order:' + randomUUID();
  assert.equal(ui.manualReceiptMatches({ ...valid, recordId: independentId, record: { ...valid.record, id: independentId } }, pending), true, 'record UUID is independent from request UUID');
  for (const malformed of ['manual-order:', 'manual-order:not-a-valid-id', 'manual-lead:' + randomUUID(), 'manual-order:' + randomUUID() + '/unexpected']) {
    assert.equal(ui.manualReceiptMatches({ ...valid, recordId: malformed, record: { ...valid.record, id: malformed } }, pending), false, malformed);
  }
  for (const changed of [
    { ...valid, createdBy: { id: 'different-user' } },
    { ...valid, requestId: randomUUID() },
    { ...valid, values: { ...values, shippingAmount: '9.00' } },
    { ...valid, record: { ...valid.record, payment_status: 'paid' } },
    { ...valid, record: { ...valid.record, currency: 'INR' } },
    { ...valid, record: { ...valid.record, id: 'other-order' } },
  ]) assert.equal(ui.manualReceiptMatches(changed, pending), false);
});

test('explicit receipt lookup recovers a completed save without repeating POST', async () => {
  let saved;
  const { ui, calls, navigations } = harness((path, init) => {
    if (init.method === 'POST') { saved = receipt('leads', JSON.parse(init.body)); return { __status: 503, code: 'MANUAL_SAVE_UNCERTAIN', error: 'Result uncertain' }; }
    return saved;
  });
  await ui.beginManualSave('leads', lead());
  const pending = ui.MANUAL.pending;
  await ui.sendManualPending(pending, { lookup: true });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].path, '/api/manual-records/requests/' + pending.requestId);
  assert.equal(navigations.length, 1);
  assert.equal(ui.MANUAL.pending, null);
});

test('a missing receipt does not clear uncertainty or create a fresh request', async () => {
  const { ui, calls } = harness((_path, init) => init.method === 'GET' ? { __status: 404, error: 'No receipt' } : { __status: 503, code: 'MANUAL_SAVE_UNCERTAIN', error: 'Unknown' });
  await ui.beginManualSave('leads', lead());
  const pending = ui.MANUAL.pending;
  const body = JSON.stringify(pending.payload);
  await ui.sendManualPending(pending, { lookup: true });
  assert.equal(ui.MANUAL.pending, pending);
  assert.equal(pending.phase, 'uncertain');
  assert.equal(JSON.stringify(pending.payload), body);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
});

test('definitive validation refusal restores editable details but conflict remains locked', async () => {
  const first = harness(() => ({ __status: 400, code: 'INVALID_MANUAL_RECORD', error: 'Check customer contact' }));
  await first.ui.beginManualSave('leads', lead());
  assert.equal(first.ui.MANUAL.pending, null);
  assert.equal(first.ui.MANUAL.active.values.name, 'Fixture Customer');
  assert.match(first.node('#modal-host').innerHTML, /No record was saved/);
  assert.match(first.node('#modal-host').innerHTML, /<form id="manual-create-form"/);
  const second = harness(() => ({ __status: 409, code: 'MANUAL_REQUEST_CONFLICT', error: 'Different request data' }));
  await second.ui.beginManualSave('leads', lead());
  assert.equal(second.ui.MANUAL.pending.phase, 'conflict');
  assert.match(second.node('#modal-host').innerHTML, /data-action="manual-retry" disabled/);
  assert.equal(second.navigations.length, 0);
});

test('pending requests survive same-account tab reload without an automatic network retry', async () => {
  const storage = new Map();
  const first = harness(() => ({ __status: 503, code: 'MANUAL_SAVE_UNCERTAIN', error: 'Unknown' }), storage);
  await first.ui.beginManualSave('leads', lead());
  const requestId = first.ui.MANUAL.pending.requestId;
  const originalBody = JSON.stringify(first.ui.MANUAL.pending.payload);
  const second = harness(() => { throw new Error('No request is authorized on restore'); }, storage);
  second.ui.initializeManualEntrySession();
  assert.equal(second.calls.length, 0);
  assert.equal(second.ui.MANUAL.pending.requestId, requestId);
  assert.equal(JSON.stringify(second.ui.MANUAL.pending.payload), originalBody);
  second.ui.S.user = { id: 'another-user', email: 'other@example.invalid', role: 'sales' };
  second.ui.initializeManualEntrySession();
  assert.equal(second.ui.MANUAL.pending, null);
  assert.equal(storage.size, 0);
});

test('permission refusal clears private pending customer details and late responses cannot restore them', async () => {
  const denied = harness(() => ({ __status: 403, code: 'FORBIDDEN', error: 'Permission changed' }));
  await denied.ui.beginManualSave('leads', lead());
  assert.equal(denied.ui.MANUAL.pending, null);
  assert.equal(denied.storage.size, 0);
  assert.doesNotMatch(denied.node('#modal-host').innerHTML, /Fixture Customer|customer@example.invalid/);
  let resolve;
  const late = harness((_path, init) => new Promise(done => { resolve = () => done(receipt('leads', JSON.parse(init.body))); }));
  const saving = late.ui.beginManualSave('leads', lead());
  assert.ok(late.ui.MANUAL.pending);
  late.ui.clearManualEntrySession();
  late.ui.S.user = null;
  resolve();
  await saving;
  assert.equal(late.navigations.length, 0);
  assert.equal(late.ui.MANUAL.pending, null);
  assert.equal(late.storage.size, 0);
});

test('missing manual storage warns of partial totals and disables creation without inventing zero records', async () => {
  const { ui, node, calls } = harness(() => ({ rows: [{ id: 'source-only-1', status: 'pending' }], total: 1, manualStorageReady: false, totalsComplete: false }));
  ui.S.request = 4;
  await ui.renderRecords('orders', 4);
  const page = node('#page').innerHTML;
  assert.match(page, /manual entries are not confirmed as empty/);
  assert.match(page, /source records; manual totals unavailable/);
  assert.match(page, /data-action="new-manual"[^>]*disabled/);
  assert.equal(ui.manualAllowed('orders'), false);
  await assert.rejects(ui.beginManualSave('orders', order()), /not enabled/);
  assert.equal(calls.length, 1);
});

test('only active returned staff are selectable for managers and loading never submits a profile', async () => {
  const { ui, node, calls } = harness(() => ({ rows: [
    { id: 'active-buyer', name: 'Fixture Active', role: 'staff', is_active: 1 },
    { id: 'inactive-user', name: 'Fixture Inactive', role: 'sales', is_active: 0 },
    { id: 'customer', name: 'Fixture Customer', role: 'customer', is_active: 1 },
  ] }));
  ui.S.user.role = 'manager';
  ui.S.meta.modules.forEach(module => { module.canAssignOthers = true; });
  await ui.openManualForm('leads');
  const page = node('#modal-host').innerHTML;
  assert.match(page, /value="active-buyer"/);
  assert.doesNotMatch(page, /value="inactive-user"|value="customer"/);
  assert.match(page, /Unassigned — select an owner/);
  assert.equal(ui.MANUAL.active.values.assignedTo, '');
  assert.deepEqual(calls.map(call => call.method), ['GET']);
});

test('adding and removing line items is local, bounded and preserves at least one line', async () => {
  const { ui, calls } = harness();
  await ui.openManualForm('orders');
  ui.changeManualItem('remove', 0);
  assert.equal(ui.MANUAL.active.values.items.length, 1);
  for (let i = 0; i < 25; i++) ui.changeManualItem('add');
  assert.equal(ui.MANUAL.active.values.items.length, 20);
  ui.changeManualItem('remove', 4);
  assert.equal(ui.MANUAL.active.values.items.length, 19);
  assert.equal(calls.length, 0);
});

test('native Reviews aliases pass current route parameters and stale-request identity to the renderer', async () => {
  const { ui } = harness();
  const seen = [];
  let pauses = 0;
  ui.setReviewsPause(() => { pauses++; });
  ui.setReviews(request => seen.push(request));
  ui.S.route = ui.normalizeRoute('admin/reviews/google?page=2');
  await ui.renderRoute();
  assert.equal(seen[0].view, 'google');
  assert.equal(seen[0].params.get('page'), '2');
  assert.equal(seen[0].requestId, ui.S.request);
  assert.equal(ui.routeHref('reviews/bbb'), '#/admin/reviews/bbb');
  assert.equal(pauses, 0);
  ui.S.route = 'missing';
  await ui.renderRoute();
  assert.equal(pauses, 1, 'leaving Reviews pauses view timers without requiring a renderer instance');
});
