import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../src/ui.html', import.meta.url), 'utf8');
const script = html.match(/<script nonce="__CSP_NONCE__">([\s\S]*?)<\/script>/)[1];
const prefix = script.slice(0, script.indexOf("document.addEventListener('click'"));

// Exercise real presentation and routing functions against synthetic API replies.
// No browser session, customer record, model or provider is contacted by this harness.
function harness(responses = {}) {
  const nodes = new Map();
  const calls = [];
  const stored = new Map();
  let reduced = false;
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      innerHTML: '', textContent: '', dataset: {}, value: '', disabled: false,
      style: {}, attributes: {}, children: [], isConnected: true,
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; },
      addEventListener() {}, focus() {}, getClientRects() { return [1]; },
      querySelector: (value) => node(selector + ' ' + value),
      querySelectorAll: () => [], closest: () => null,
    });
    return nodes.get(selector);
  }
  const context = vm.createContext({
    URLSearchParams, URL, Intl, Date, Number, String, JSON, Object, Array,
    setTimeout, clearTimeout, console,
    CSS: { escape: String },
    document: {
      querySelector: node, querySelectorAll: () => [],
      documentElement: { dataset: {} }, body: { style: {} }, activeElement: null,
      createElement: () => node('created'), hidden: false,
    },
    localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    matchMedia: () => ({ matches: reduced }),
    history: { pushState(_state, _unused, hash) { context.location.hash = hash; } },
    location: { hash: '#/admin/dashboard' },
    fetch: async (path, init) => {
      calls.push({ path, ...init });
      let reply = responses[path];
      if (reply === undefined) reply = responses[String(path).split('?')[0]];
      if (typeof reply === 'function') reply = await reply(path, init);
      if (reply instanceof Error) throw reply;
      if (reply === undefined) throw new Error('Unmocked read: ' + path);
      return { ok: !reply.__status || reply.__status < 400, status: reply.__status || 200, json: async () => reply };
    },
  });
  vm.runInContext(prefix + `
    globalThis.ui = { S, companyText, normalizeRoute, routeHref, splitRoute, getModule,
      allTeams, buildNav, cell, recordCell, renderRecords, renderOverview, renderDepartments,
      renderSettings, renderAI, renderRoute, renderJobDrawer, outputHTML, reportHTML,
      activityTableRow, openActivity, openAgentReport, workspaceTabs, getMotionState,
      applyMotionPreference, toggleMotion, columnsFor, api, showAuth,
      renderDrawerForTest() { const original = drawDrawer; drawDrawer = (body,title,header) => { globalThis.renderedDrawer = {body,title,header}; }; renderJobDrawer(); drawDrawer = original; },
      stubKnowledge(callback) { globalThis.renderKnowledgeWorkspace = callback; },
      stubRoute(callback) { renderRoute = callback; },
      stubAuth(callback) { showAuth = callback; },
      navigate,
    };
  })();`, context);
  context.ui.S.user = { id: 'fixture-admin', name: 'Fixture User', role: 'admin' };
  context.ui.S.meta = { modules: [], teams: [], knowledge: { canManage: false } };
  return { ui: context.ui, context, nodes, node, calls, stored, setReduced: value => { reduced = value; } };
}

const MODULES = ['leads','orders','parts','tickets','customers','users','suppliers','disputes','returns','refunds','chats','contacts','crm']
  .map(key => ({ key, label: key, columns: [{ key: 'id', label: 'Record ID' }, { key: 'name', label: 'Name' }, { key: 'status', label: 'Source status' }], statuses: ['open','closed'], writable: true }));

const TEAMS = ['sales','support','buying','orders','disputes','reputation','content']
  .map(key => ({ key, label: key + ' AI', description: 'Record recommendations.', modules: ['leads','orders','tickets','parts'] }));

test('ending a session clears retained record data and invalidates pending route renders', () => {
 const {ui,node}=harness();ui.S.data={kind:'records',rows:[{id:'private-fixture'}]};ui.S.settings={privateFixture:true};ui.S.reportData={byAgent:[{id:'private-agent'}]};ui.S.search='Private customer';ui.S.request=7;ui.S.csrf='old-fixture-token';ui.S.meta.modules=MODULES;node('#page').innerHTML='Private fixture content';
 ui.showAuth('Session ended');
 assert.equal(ui.S.user,null);assert.equal(ui.S.csrf,'');assert.equal(ui.S.data,null);assert.equal(ui.S.settings,null);assert.equal(ui.S.reportData,null);assert.equal(ui.S.search,'');assert.equal(ui.S.meta.modules.length,0);assert.equal(ui.S.request,8);assert.equal(ui.S.authEpoch,1);assert.equal(node('#page').innerHTML,'');
});

test('late success and unauthorized replies from an old session cannot update or sign out the current user', async () => {
 for(const reply of [{csrf:'old-token',rows:[{id:'private-fixture'}]},{__status:401,error:'Old session expired'}]){
  let resolve;const {ui}=harness({'/api/delayed':()=>new Promise(done=>{resolve=done})});const pending=ui.api('/api/delayed');
  ui.S.user={id:'new-fixture-user',name:'New user',role:'sales'};ui.S.csrf='new-token';
  resolve(reply);await assert.rejects(pending,error=>error.code==='SESSION_CHANGED');assert.equal(ui.S.user.id,'new-fixture-user');assert.equal(ui.S.csrf,'new-token');
 }
});

test('a session reset rejects a late reply even when the same account signs in again', async () => {
 let resolve;const {ui}=harness({'/api/delayed':()=>new Promise(done=>{resolve=done})});const user=ui.S.user,pending=ui.api('/api/delayed');
 ui.showAuth();ui.S.user=user;ui.S.csrf='new-session-token';resolve({csrf:'old-session-token'});
 await assert.rejects(pending,error=>error.code==='SESSION_CHANGED');assert.equal(ui.S.csrf,'new-session-token');
});

test('company aliases and every legacy native module remain addressable', () => {
  const { ui } = harness();
  const expected = {
    'admin/dashboard': 'overview', 'admin/crm': 'records/leads', 'admin/orders': 'records/orders',
    'admin/inventory': 'records/parts', 'admin/support': 'records/tickets',
    'admin/departments': 'departments', 'admin/content': 'ai/content',
    'admin/reports': 'activity', 'admin/settings': 'settings', 'admin/users': 'records/users',
  };
  for (const [input, output] of Object.entries(expected)) assert.equal(ui.normalizeRoute(input), output);
  for (const module of MODULES) assert.equal(ui.normalizeRoute('#/records/' + module.key), 'records/' + module.key);
  for (const team of TEAMS) assert.equal(ui.normalizeRoute('admin/departments/' + team.key), 'ai/' + team.key);
  assert.equal(ui.routeHref('records/tickets'), '#/admin/support');
  assert.equal(ui.normalizeRoute('https://untrusted.invalid/path'), 'missing');
});

test('knowledge navigation retains exact record and filter parameters inside the portal', async () => {
  const { ui } = harness();
  const seen = [];
  ui.stubKnowledge(request => { seen.push(request); });
  ui.S.route = ui.normalizeRoute('#/admin/knowledge/revisions?id=fixture-record&q=Engine%20fitment');
  await ui.renderRoute();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].view, 'revisions');
  assert.equal(seen[0].params.get('id'), 'fixture-record');
  assert.equal(seen[0].params.get('q'), 'Engine fitment');
  assert.equal(seen[0].requestId, ui.S.request);
  assert.equal(ui.routeHref(ui.S.route), '#/admin/knowledge/revisions?id=fixture-record&q=Engine%20fitment');
});

test('navigation uses actual permissions and does not invent departments when metadata is empty', () => {
  const { ui, node } = harness();
  ui.S.meta.modules = MODULES.filter(module => ['leads','orders','tickets'].includes(module.key));
  ui.S.meta.teams = TEAMS.filter(team => ['sales','support'].includes(team.key));
  ui.buildNav();
  assert.match(node('#primary-nav').innerHTML, /Dashboard/);
  assert.match(node('#primary-nav').innerHTML, /data-route="records\/tickets"/);
  assert.doesNotMatch(node('#primary-nav').innerHTML, /Inventory|data-route="ai\/content"/);
  assert.doesNotMatch(node('#admin-nav').innerHTML, /records\/users/);
  assert.doesNotMatch(node('#knowledge-nav').innerHTML, /knowledge\/(upload|manage|revisions)/);
  assert.match(node('#ai-nav').innerHTML, /Sales Assistant/);
  assert.doesNotMatch(node('#ai-nav').innerHTML, /Sales AI|Buying Assistant/);
  ui.S.meta.teams = [];
  assert.equal(ui.allTeams().length, 0);
});

test('all thirteen source modules and management knowledge routes are present for permitted admin', () => {
  const { ui, node } = harness();
  ui.S.meta = { modules: MODULES, teams: TEAMS, knowledge: { canManage: true } };
  ui.buildNav();
  for (const key of ['upload','manage','revisions']) assert.match(node('#knowledge-nav').innerHTML, new RegExp('knowledge/' + key));
  for (const module of MODULES) {
    const found = node('#admin-nav').innerHTML.includes('records/' + module.key) ||
      ui.workspaceTabs(module.key).includes('records/' + module.key);
    assert.equal(found, true, module.key + ' must remain reachable');
  }
});

test('every source cell is a native keyboard button to the exact record, with escaped values', async () => {
  const records = [{ id: 'ticket-a', name: '<img src=x onerror=alert(1)>', status: 'open' }, { id: 'ticket-b', name: null, status: 'closed' }];
  const { ui, node, calls } = harness({ '/api/records/tickets': { rows: records, total: 2 } });
  ui.S.meta.modules = MODULES;
  ui.S.request = 12;
  await ui.renderRecords('tickets', 12);
  const page = node('#page').innerHTML;
  assert.equal((page.match(/class="record-cell"/g) || []).length, 6);
  assert.equal((page.match(/data-open-id="ticket-a"/g) || []).length, 3);
  assert.equal((page.match(/data-open-id="ticket-b"/g) || []).length, 3);
  assert.match(page, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(page, /<img src=x/);
  assert.match(page, /Source fields are read-only; workflow updates are separate/);
  assert.match(page, /3 of 3 columns visible/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(ui.S.data.rows[0].name, records[0].name, 'source values must not be rewritten');
});

test('a source module outside metadata is unavailable without an API read', async () => {
  const { ui, node, calls } = harness();
  ui.S.meta.modules = MODULES.filter(module => module.key === 'leads');
  await ui.renderRecords('users', 1);
  assert.equal(calls.length, 0);
  assert.match(node('#page').innerHTML, /not available to your account/);
});

test('stale record responses cannot replace the newly selected workspace', async () => {
  const { ui, node } = harness({ '/api/records/tickets': { rows: [{ id: 'old' }], total: 1 } });
  ui.S.meta.modules = MODULES;
  ui.S.request = 2;
  node('#page').innerHTML = 'New workspace';
  await ui.renderRecords('tickets', 1);
  assert.equal(node('#page').innerHTML, 'New workspace');
});

test('dashboard reflects returned counts, exact activity totals and queue totals without fabricated money', async () => {
  const { ui, node, calls } = harness({
    '/api/overview': { counts: { leads: 17, orders: 9, parts: 3, tickets: 4 }, ai: { queued: 2, running: 1, completed: 6, failed: 0 }, activity: [] },
    '/api/reports': { summary: { record_views: 26, updates: 7, ai_completed: 6, ai_failed: 0 }, measurementStartedAt: '2026-11-28T09:00:00Z' },
  });
  ui.S.meta = { modules: MODULES, teams: TEAMS };
  ui.S.request = 2;
  await ui.renderOverview(2);
  const page = node('#page').innerHTML;
  assert.match(page, /Company dashboard/);
  assert.match(page, /metric-value">17</);
  assert.match(page, /<strong>26<\/strong>/);
  assert.match(page, /<span>Queued<\/span><strong>2<\/strong>/);
  assert.match(page, /Reporting began/);
  assert.doesNotMatch(page, /revenue|forecast|profit|conversion rate|AI work|Cloudflare|ChatGPT|Claude/i);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('unavailable report totals remain unavailable and missing source counts remain unknown', async () => {
  const { ui, node } = harness({
    '/api/overview': { counts: { leads: null }, ai: {}, activity: [] },
    '/api/reports': { __status: 503, error: 'Reporting unavailable' },
  });
  ui.S.meta = { modules: MODULES, teams: TEAMS };
  ui.S.request = 3;
  await ui.renderOverview(3);
  const page = node('#page').innerHTML;
  assert.match(page, /Activity totals are unavailable/);
  assert.match(page, /metric-value">—<\/div>/);
  assert.doesNotMatch(page, /metric-value">0<\/div>/);
});

test('visible job details retain evidence and failure but omit provider/model presentation', () => {
  const { ui, context } = harness();
  ui.S.meta.teams = TEAMS;
  ui.S.drawer = { type: 'job', data: {
    id: 'fixture-job', team: 'sales', module: 'leads', record_id: 'lead-17', status: 'failed',
    model: '@cf/meta/llama-3.3-70b-instruct', error: 'Workers AI service could not run @cf/meta/llama-3.3-70b-instruct',
    output: { summary: 'Verify the customer’s engine code.', model: 'provider-model', provider: 'Cloudflare', evidence: ['Source lead-17'] },
  } };
  ui.renderDrawerForTest();
  const view = context.renderedDrawer.header + context.renderedDrawer.body;
  assert.match(view, /Sales Assistant/);
  assert.match(view, /Verify the customer/);
  assert.match(view, /Source lead-17/);
  assert.match(view, /failed/i);
  assert.doesNotMatch(view, /Workers AI|Cloudflare|@cf\/|llama|provider-model|ChatGPT|Claude/);
  assert.equal(ui.S.drawer.data.model, '@cf/meta/llama-3.3-70b-instruct', 'raw server response is preserved');
});

test('settings present verified service state under company labels without model identifiers', async () => {
  const { ui, node, calls } = harness({ '/api/settings': {
    readOnly: true, policies: { enabled: true, onOpen: false, maxPerDay: 35, maxPerRun: 3 },
    integrations: [{ name: 'Workers AI', status: 'configured', detail: 'Seven internal AI workspaces.', resource: '@cf/meta/llama-3.3-70b-instruct' }],
    checks: [{ id: 'ai-runtime', status: 'passed', created_at: '2026-11-28T09:00:00Z' }],
  } });
  ui.S.request = 9;
  await ui.renderSettings(9);
  const page = node('#page').innerHTML;
  assert.match(page, /AUAPW assistants/);
  assert.match(page, /Configured/);
  assert.match(page, /View only/);
  assert.match(page, /value="35" disabled/);
  assert.doesNotMatch(page, /Workers AI|@cf\/|llama|ChatGPT|Claude/);
  assert.equal(calls[0].method, 'GET');
});

test('audit event cells and per-person report cells are inspectable without mutation controls', () => {
  const { ui } = harness();
  const row = ui.activityTableRow({ id: 'event-1', actor_name: 'Fixture Agent', action: 'record_opened', module: 'tickets', record_id: 'ticket-1', outcome: 'opened', created_at: '2026-11-28T09:00:00Z' }, 0);
  assert.equal((row.match(/data-activity-index="0"/g) || []).length, 8);
  const assistantRow = ui.activityTableRow({ id: 'event-2', action: 'ai_job_created', module: 'leads', record_id: 'lead-1' }, 1);
  assert.match(assistantRow, /Assistant Job Created/);
  assert.doesNotMatch(assistantRow, /\bAi\b|\bAI\b/);
  const report = ui.reportHTML({ summary: {}, byAgent: [{ name: 'Fixture Agent', opened: 2, confirmed: 1, unable: 0, follow_up: 1, observed_duration_ms: 120000 }], byOutcome: [] });
  assert.equal((report.match(/data-report-agent="0"/g) || []).length, 6);
  assert.match(report, /2m/);
  assert.doesNotMatch(report, /<input|<form|type="submit"/);
});

test('background pause is persistent and device reduced motion cannot be overridden', () => {
  const { ui, node, context, stored, setReduced } = harness();
  ui.applyMotionPreference();
  assert.equal(context.document.documentElement.dataset.motion, 'running');
  ui.toggleMotion();
  assert.equal(stored.get('auapw.motion'), 'paused');
  assert.equal(context.document.documentElement.dataset.motion, 'paused');
  assert.equal(node('#motion-toggle').attributes['aria-pressed'], 'true');
  ui.toggleMotion();
  assert.equal(stored.get('auapw.motion'), 'running');
  setReduced(true);
  ui.applyMotionPreference();
  assert.equal(node('#motion-toggle').disabled, true);
  assert.equal(context.document.documentElement.dataset.motion, 'paused');
  ui.toggleMotion();
  assert.equal(context.document.documentElement.dataset.motion, 'paused');
});

test('workflow requests still send existing same-origin session and CSRF contract', async () => {
  const { ui, calls } = harness({ '/api/records/tickets/ticket-1/action': { ok: true } });
  ui.S.csrf = 'synthetic-csrf';
  await ui.api('/api/records/tickets/ticket-1/action', { method: 'POST', body: { action: 'add_note', note: 'Synthetic workflow test' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].credentials, 'same-origin');
  assert.equal(calls[0].headers['x-csrf-token'], 'synthetic-csrf');
  assert.deepEqual(JSON.parse(calls[0].body), { action: 'add_note', note: 'Synthetic workflow test' });
});

test('supplied company logo is embedded once and reference marketing assertions are absent', () => {
  const encoded = html.match(/<symbol id="auapw-company-mark"[^>]*><image[^>]*href="data:image\/jpeg;base64,([^"]+)"/)[1];
  const image = Buffer.from(encoded, 'base64');
  assert.equal(image.length, 144317);
  assert.equal((html.match(/data:image\/jpeg;base64,/g) || []).length, 1);
  assert.ok(html.includes('prefers-reduced-motion:reduce'));
  assert.ok(html.includes('data-action="toggle-motion"'));
  assert.doesNotMatch(html, /404\) 555-0187|90-DAY WARRANTY|2,000\+ Salvage/);
});

test('final embedded shell and real knowledge module parse together under existing CSP', () => {
  const knowledge = readFileSync(new URL('../src/knowledge-ui.js', import.meta.url), 'utf8');
  assert.equal((script.match(/__KNOWLEDGE_UI_CODE__/g) || []).length, 1);
  assert.doesNotThrow(() => new vm.Script(script.replace('__KNOWLEDGE_UI_CODE__', knowledge)));
  assert.match(html, /<style nonce="__CSP_NONCE__">/);
  assert.match(html, /<script nonce="__CSP_NONCE__">/);
  const documentMarkup = html.slice(0, html.indexOf('<script nonce='));
  assert.doesNotMatch(documentMarkup, /\son(?:click|keydown|load|submit)=/i);
});


test('security-setup refusals clear the authenticated view but ordinary permission refusals do not', async () => {
  const { ui, node } = harness({
    '/api/private': { __status: 403, error: 'Security setup is required', setupRequired: true },
    '/api/forbidden': { __status: 403, error: 'Not allowed' },
  });
  let resets = 0;
  ui.stubAuth(() => { resets++; });
  await assert.rejects(ui.api('/api/forbidden'), /Not allowed/);
  assert.equal(resets, 0);
  assert.equal(ui.S.user.id, 'fixture-admin');
  ui.S.csrf = 'old-session-token';
  await assert.rejects(ui.api('/api/private'), /Security setup/);
  assert.equal(resets, 1);
  assert.equal(ui.S.user, null);
  assert.equal(ui.S.csrf, '');
  assert.match(node('#login-message').innerHTML, /required account security setup/);
});

test('background pause still works when browser storage is unavailable', () => {
  const { ui, context } = harness();
  context.localStorage.getItem = () => { throw new Error('Storage blocked'); };
  context.localStorage.setItem = () => { throw new Error('Storage blocked'); };
  ui.toggleMotion();
  assert.equal(context.document.documentElement.dataset.motion, 'paused');
  ui.toggleMotion();
  assert.equal(context.document.documentElement.dataset.motion, 'running');
});


test('obsolete saved column preferences cannot hide every source column', async () => {
  const { ui, node } = harness({ '/api/records/tickets': { rows: [{ id: 'fixture-ticket', name: 'Fixture ticket', status: 'open' }], total: 1 } });
  ui.S.meta.modules = MODULES;
  ui.S.columns.tickets = ['removed_column'];
  ui.S.request = 4;
  await ui.renderRecords('tickets', 4);
  assert.match(node('#page').innerHTML, /3 of 3 columns visible/);
  assert.equal((node('#page').innerHTML.match(/class="record-cell"/g) || []).length, 3);
});
