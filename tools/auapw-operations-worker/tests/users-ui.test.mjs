import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// The build inlines the requirements index; an empty list keeps the template executable here.
const html = readFileSync(new URL('../src/ui.html', import.meta.url), 'utf8').replace('__MASTER_REQUIREMENTS_DATA__', '[]');
const script = html.match(/<script nonce="__CSP_NONCE__">([\s\S]*?)<\/script>/)[1];
const prefix = script.slice(0, script.indexOf("document.addEventListener('click'"));
const userUi = readFileSync(new URL('../src/users-ui.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const fields = () => ({ name: 'Fixture Teammate', email: 'teammate@example.invalid', role: 'sales', password: 'Violet!493Fixture' });

function success(payload, extra = {}) {
  return { ok: true, requestId: payload.requestId,
    user: { id: 'fixture-new-user', name: payload.name, email: payload.email, role: payload.role, is_active: 1 },
    security: { mustChangePassword: true, mustEnrolTotp: false, setupUrl: 'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security' },
    duplicate: false, message: 'Created.', ...extra };
}

function harness(responder = () => ({ rows: [], total: 0 })) {
  const nodes = new Map(), calls = [], navigations = [], notices = [], storageWrites = [];
  function node(key) {
    if (!nodes.has(key)) nodes.set(key, { innerHTML: '', textContent: '', value: '', children: [], style: {}, dataset: {},
      classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, removeAttribute() {}, addEventListener() {}, focus() {},
      querySelector: selector => node(key + ' ' + selector), querySelectorAll: () => [], closest: () => null });
    return nodes.get(key);
  }
  const storage = { getItem: () => null, setItem: (key, value) => storageWrites.push({ key, value }), removeItem() {} };
  const context = vm.createContext({
    console, URLSearchParams, URL, Intl, Date, crypto: { randomUUID }, setTimeout, clearTimeout,
    document: { querySelector: node, querySelectorAll: () => [], body: { style: {} }, documentElement: { dataset: {} }, activeElement: null },
    CSS: { escape: String }, location: { hash: '#/admin/users' }, history: { pushState() {} },
    localStorage: storage, sessionStorage: storage,
    fetch: async (path, init) => {
      calls.push({ path, ...init });
      const result = await responder(path, init, calls.length);
      if (result instanceof Error) throw result;
      return { status: result?.__status || 200, ok: !result?.__status || result.__status < 400, json: async () => result };
    },
  });
  vm.runInContext(prefix + '\n' + userUi + '\n'
    + 'globalThis.ui={S,USER_CREATION,manualUserAllowed,manualUserActionButton,manualUserValues,manualUserReceiptMatches,'
    + 'openManualUserForm,beginManualUserSave,submitManualUserForm,checkManualUserCreation,handleManualUserAction,'
    + 'clearUserCreationSession,closeModal,showAuth,renderRecords,renderOverview,'
    + 'setNavigation(callback){navigate=callback;},setNotice(callback){toast=callback;}};})();', context);
  const ui = context.ui;
  ui.S.user = { id: 'fixture-admin', name: 'Fixture Admin', email: 'owner@example.invalid', role: 'admin' };
  ui.S.csrf = 'fixture-csrf';
  ui.S.meta = { modules: [{ key: 'users', label: 'Team & users', columns: [{ key: 'id', label: 'ID' }], statuses: [] }], teams: [],
    userManagement: { canCreate: true, storageReady: true, roles: ['sales', 'staff', 'manager', 'admin'].map(value => ({ value, label: value, description: 'Role ' + value })) } };
  ui.setNavigation(route => { navigations.push(route); });
  ui.setNotice((message, error) => notices.push({ message, error }));
  return { ui, node, context, calls, navigations, notices, storageWrites };
}

test('manual team-user entry is visible to admins and opening it sends nothing', () => {
  const { ui, node, calls, storageWrites } = harness();
  assert.match(ui.manualUserActionButton(), /Create user manually/);
  ui.openManualUserForm();
  const markup = node('#modal-host').innerHTML;
  assert.match(markup, /Full name/);
  assert.match(markup, /Work email/);
  assert.match(markup, /value="sales" selected/);
  assert.match(markup, /Confirm temporary password/);
  assert.match(markup, /No invitation email is sent/);
  assert.match(markup, /any authenticator setup required by company policy/);
  assert.match(markup, /href="https:\/\/auapw-staging\.jolly-poetry-b8b3\.workers\.dev\/admin\/login"/);
  assert.match(markup, /They can then return to this operations portal/);
  assert.doesNotMatch(markup, /id="user-create-password"[^>]*value=/);
  assert.equal(calls.length, 0);
  assert.equal(storageWrites.length, 0);
});

test('role and server capability gates prevent any submission', async () => {
  const { ui, calls } = harness();
  ui.S.meta.userManagement.canCreate = false;
  assert.match(ui.manualUserActionButton(), /disabled aria-describedby/);
  ui.openManualUserForm();
  assert.equal(ui.USER_CREATION.active, null);
  ui.S.meta.userManagement.canCreate = true; ui.S.user.role = 'manager';
  assert.equal(ui.manualUserActionButton(), '');
  await assert.rejects(ui.beginManualUserSave({}, fields()), /not enabled/);
  assert.equal(calls.length, 0);
});

test('client checks normalized identity and temporary-password requirements', () => {
  const { ui } = harness();
  const normalized = ui.manualUserValues({ ...fields(), name: ' Fixture Teammate ', email: ' TEAMMATE@example.invalid ' });
  assert.equal(normalized.name, 'Fixture Teammate');
  assert.equal(normalized.email, 'teammate@example.invalid');
  for (const changed of [{ name: 'A' }, { name: 'x'.repeat(121) }, { email: 'not-an-email' }, { role: 'customer' },
    { password: 'short' }, { password: 'onlylowercaseletters' }, { password: 'AAAAaaaa2222!' }, { password: 'CompanyPassword!9' },
    { password: 'Teammate!Something72' }, { password: 'x'.repeat(201) }, { privileged: true }]) {
    assert.throws(() => ui.manualUserValues({ ...fields(), ...changed }));
  }
  ui.S.meta.userManagement.roles = [{ value: 'sales', label: 'Sales' }];
  assert.throws(() => ui.manualUserValues({ ...fields(), role: 'admin' }));
});

test('password confirmation mismatch does not send a request', async () => {
  const { ui, node, calls } = harness();
  ui.openManualUserForm();
  for (const [key, value] of Object.entries(fields())) node('#user-create-' + key).value = value;
  node('#user-create-password-confirm').value = 'Different!43Example';
  await ui.submitManualUserForm(ui.USER_CREATION.active);
  assert.equal(calls.length, 0);
  assert.match(node('#user-create-error').innerHTML, /do not match/);
});

test('one explicit submit uses the existing CSRF transport, clears credentials and opens the exact user', async () => {
  const { ui, node, calls, navigations, storageWrites } = harness((_path, init) => success(JSON.parse(init.body)));
  ui.openManualUserForm(); const raw = fields();
  node('#user-create-password').value = raw.password;
  node('#user-create-password-confirm').value = raw.password;
  await ui.beginManualUserSave(ui.USER_CREATION.active, raw);
  assert.equal(calls.length, 1); assert.equal(calls[0].method, 'POST'); assert.equal(calls[0].path, '/api/admin/users');
  assert.equal(calls[0].credentials, 'same-origin'); assert.equal(calls[0].headers['x-csrf-token'], 'fixture-csrf');
  const sent = JSON.parse(calls[0].body);
  assert.match(sent.requestId, /^[a-f0-9-]{36}$/); assert.equal(sent.password, fields().password);
  assert.equal(raw.password, ''); assert.equal(node('#user-create-password').value, '');
  assert.equal(node('#user-create-password-confirm').value, '');
  assert.equal(ui.USER_CREATION.pending, null); assert.equal(ui.USER_CREATION.active, null);
  assert.deepEqual(navigations, ['records/users?scope=all&period=all&recordId=fixture-new-user']);
  assert.equal(storageWrites.length, 0);
});

test('credentials are discarded while the save is in flight, and closing clears all retained state', async () => {
  let complete, captured;
  const { ui, node, storageWrites, navigations } = harness((_path, init) => {
    captured = JSON.parse(init.body); return new Promise(resolve => { complete = resolve; });
  });
  ui.openManualUserForm(); const raw = fields();
  const saving = ui.beginManualUserSave(ui.USER_CREATION.active, raw);
  assert.equal(raw.password, '');
  assert.equal(JSON.stringify(ui.USER_CREATION).includes(fields().password), false);
  assert.equal(node('#modal-host').innerHTML.includes(fields().password), false);
  ui.closeModal();
  assert.equal(ui.USER_CREATION.pending, null);
  complete(success(captured)); await saving;
  assert.equal(navigations.length, 0); assert.equal(storageWrites.length, 0);
});

test('uncertain saves retain only public fields and use GET recovery without repeating POST', async () => {
  let saved;
  const { ui, node, calls, navigations, storageWrites } = harness((_path, init) => {
    if (init.method === 'POST') { saved = success(JSON.parse(init.body)); return new Error('Interrupted'); }
    return { ...saved, duplicate: true, credentialsChanged: false };
  });
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  const pending = ui.USER_CREATION.pending;
  assert.equal(pending.phase, 'uncertain');
  assert.equal(Object.hasOwn(pending, 'password'), false);
  assert.deepEqual(Object.keys(pending.fields), ['name', 'email', 'role']);
  assert.match(node('#modal-host').innerHTML, /Check creation status/);
  assert.doesNotMatch(node('#modal-host').innerHTML, /<input|<select|<textarea/);
  ui.openManualUserForm(); assert.equal(calls.length, 1);
  await ui.checkManualUserCreation();
  assert.equal(calls.length, 2); assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].path, '/api/admin/users/requests/' + pending.requestId);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(navigations.length, 1); assert.equal(storageWrites.length, 0);
});

test('receipt lookup missing allows only deliberate password re-entry on the original identity and request', async () => {
  let posts = 0;
  const { ui, node, calls } = harness((_path, init) => init.method === 'GET'
    ? { __status: 404, error: 'Receipt not found.' }
    : ++posts === 1 ? new Error('Interrupted') : success(JSON.parse(init.body)));
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  const first = plain(ui.USER_CREATION.pending);
  await ui.checkManualUserCreation();
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.USER_CREATION.pending.canReenter, true);
  await ui.handleManualUserAction('reenter');
  assert.equal(ui.USER_CREATION.active.requestId, first.requestId);
  assert.equal(ui.USER_CREATION.active.lockIdentity, true);
  assert.match(node('#modal-host').innerHTML, /name="email"[^>]*readonly/);
  assert.match(node('#modal-host').innerHTML, /id="user-create-role"[^>]*disabled/);
  await assert.rejects(ui.beginManualUserSave(ui.USER_CREATION.active, { ...fields(), email: 'another@example.invalid' }), /unchanged/);
  await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  const postCalls = calls.filter(call => call.method === 'POST');
  assert.equal(postCalls.length, 2);
  assert.equal(JSON.parse(postCalls[0].body).requestId, JSON.parse(postCalls[1].body).requestId);
});

test('existing-email conflict is not success and does not expose or reuse credentials', async () => {
  const { ui, node, calls, navigations } = harness(() => ({ __status: 409, code: 'USER_EMAIL_EXISTS', error: 'Account exists.' }));
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  assert.equal(calls.length, 1); assert.equal(navigations.length, 0);
  assert.equal(ui.USER_CREATION.pending, null); assert.equal(ui.USER_CREATION.active.requestId, null);
  assert.match(node('#modal-host').innerHTML, /No existing password or role was changed/);
  assert.equal(JSON.stringify(ui.USER_CREATION).includes(fields().password), false);
  assert.equal(node('#user-create-password').value, '');
});

test('duplicate creation receipts clearly preserve the original password and explain first sign-in', async () => {
  const { ui, notices, navigations } = harness((_path, init) => success(JSON.parse(init.body), { duplicate: true, credentialsChanged: false }));
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  assert.equal(notices.length, 1);
  assert.match(notices[0].message, /^This user was already created\. The password from the original submission is unchanged\./);
  assert.match(notices[0].message, /First sign in through AUAPW account sign-in, change that temporary password/);
  assert.doesNotMatch(notices[0].message, /^Team user created/);
  assert.equal(notices[0].message.includes(fields().password), false);
  assert.deepEqual(navigations, ['records/users?scope=all&period=all&recordId=fixture-new-user']);
});

test('invalid or mismatched success receipts remain uncertain', async () => {
  const { ui, calls, navigations } = harness((_path, init) => success(JSON.parse(init.body), { requestId: randomUUID() }));
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  assert.equal(ui.USER_CREATION.pending.phase, 'uncertain');
  assert.equal(navigations.length, 0); ui.openManualUserForm(); assert.equal(calls.length, 1);
  const pending = ui.USER_CREATION.pending, receipt = success({ ...pending.fields, requestId: pending.requestId });
  assert.equal(ui.manualUserReceiptMatches(receipt, pending), true);
  for (const change of [{ user: { ...receipt.user, email: 'other@example.invalid' } }, { user: { ...receipt.user, role: 'admin' } },
    { user: { ...receipt.user, is_active: 0 } }, { security: { ...receipt.security, mustChangePassword: false } },
    { security: { ...receipt.security, setupUrl: 'https://untrusted.example/security' } }]) {
    assert.equal(ui.manualUserReceiptMatches({ ...receipt, ...change }, pending), false);
  }
});

test('permission loss clears pending credentials and disables stale creation controls', async () => {
  const { ui, calls, navigations } = harness(() => ({ __status: 403, error: 'Administrator access required.' }));
  ui.openManualUserForm(); await ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  assert.equal(ui.USER_CREATION.pending, null); assert.equal(ui.USER_CREATION.active, null);
  assert.equal(ui.S.meta.userManagement.canCreate, false);
  assert.equal(calls.length, 1); assert.equal(navigations.length, 0);
});

test('late responses cannot create success UI or erase a different signed-in owner form', async () => {
  let complete, captured;
  const { ui, navigations } = harness((_path, init) => {
    captured = JSON.parse(init.body); return new Promise(resolve => { complete = resolve; });
  });
  ui.openManualUserForm(); const saving = ui.beginManualUserSave(ui.USER_CREATION.active, fields());
  ui.S.user = { id: 'different-admin', email: 'other-owner@example.invalid', role: 'admin' };
  ui.openManualUserForm(); const other = ui.USER_CREATION.active;
  complete(success(captured)); await saving;
  assert.equal(ui.USER_CREATION.active, other); assert.equal(navigations.length, 0);
});

test('dashboard and Team & users list expose the new control through actual shell rendering', async () => {
  const { ui, node } = harness(path => path.startsWith('/api/records/') ? { rows: [], total: 0 } : path === '/api/overview' ? { counts: {}, activity: [], ai: {} } : {});
  await ui.renderRecords('users', ui.S.request);
  assert.match(node('#page').innerHTML, /data-user-action="create"/);
  assert.match(node('#page').innerHTML, /First sign-in for new users/);
  assert.match(node('#page').innerHTML, /href="https:\/\/auapw-staging\.jolly-poetry-b8b3\.workers\.dev\/admin\/login"/);
  await ui.renderOverview(ui.S.request);
  assert.match(node('#page').innerHTML, /Create user manually/);
  ui.S.user.role = 'staff'; await ui.renderOverview(ui.S.request);
  assert.doesNotMatch(node('#page').innerHTML, /Create user manually/);
});

test('sign-out removes the manual user state and credential inputs', () => {
  const { ui, node } = harness();
  ui.openManualUserForm();
  node('#user-create-password').value = fields().password;
  ui.showAuth();
  assert.equal(ui.USER_CREATION.active, null); assert.equal(ui.USER_CREATION.pending, null);
  assert.equal(node('#user-create-password').value, '');
  assert.equal(ui.S.user, null);
});
