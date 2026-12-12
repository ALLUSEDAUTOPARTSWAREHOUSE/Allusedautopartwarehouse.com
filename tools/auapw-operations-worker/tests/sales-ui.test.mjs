import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The build inlines the requirements index; an empty list keeps the template executable here.
const html = readFileSync(new URL('../src/ui.html', import.meta.url), 'utf8').replace('__MASTER_REQUIREMENTS_DATA__', '[]');
const script = html.match(/<script nonce="__CSP_NONCE__">([\s\S]*?)<\/script>/)[1];
const interactive = script.slice(0, script.indexOf('\n__KNOWLEDGE_UI_CODE__'));
const columns = [{ key: 'id', label: 'Record ID' }, { key: 'name', label: 'Name' }, { key: 'status', label: 'Source status' }];
const moduleFixture = key => ({ key, label: key, columns, statuses: ['new','closed'], workflowStatuses: ['unreviewed','in_progress','confirmed'], writable: true, minRole: 1 });

// Run the actual delegated click/change/keyboard handlers, with deterministic
// timers and read-only fixtures. This harness never contacts a live service.
function harness(responses = {}) {
  const elements = [], events = new Map(), timers = new Map(), calls = [], stored = new Map();
  let timerId = 0, context;
  const dataName = key => key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  class Element {
    constructor(tag = 'div', properties = {}) {
      this.tagName = tag.toUpperCase(); this.id = ''; this.className = ''; this.dataset = {};
      this.style = {}; this.children = []; this.attributes = {}; this.listeners = new Map();
      this.innerHTML = ''; this.textContent = ''; this.value = ''; this.checked = false;
      this.disabled = false; this.open = false; this.isConnected = true; this.scrollTop = 0; this.scrollLeft = 0;
      this.classList = { add() {}, remove() {}, toggle() {} };
      Object.assign(this, properties); elements.push(this);
    }
    matches(selector) {
      return selector.split(',').some(part => {
        const rule = part.trim();
        if (rule.includes(':checked') && !this.checked) return false;
        const tag = rule.match(/^[a-z]+/i)?.[0];
        if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) return false;
        const id = rule.match(/#([\w-]+)/)?.[1];
        if (id && this.id !== id) return false;
        if ([...rule.matchAll(/\.([\w-]+)/g)].some(([, value]) => !this.className.split(' ').includes(value))) return false;
        return [...rule.matchAll(/\[([\w-]+)(?:=["']?([^\]"']+)["']?)?\]/g)].every(([, name, value]) => {
          const actual = name.startsWith('data-') ? this.dataset[dataName(name.slice(5))] : name in this ? this[name] : this.attributes[name];
          return value === undefined ? actual !== undefined && actual !== false : String(actual) === value;
        });
      });
    }
    closest(selector) { for (let node = this; node; node = node.parent) if (node.matches(selector)) return node; return null; }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    querySelectorAll(selector) { return elements.filter(node => node !== this && this.contains(node) && node.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    append(child) { child.parent = this; this.children.push(child); }
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    focus() { context.document.activeElement = this; }
    setSelectionRange(start, end, direction) { this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction; }
    getBoundingClientRect() { return this.rect || { top: 100, bottom: 140, left: 180, right: 320 }; }
    getClientRects() { return this.isConnected ? [this.getBoundingClientRect()] : []; }
    remove() { this.isConnected = false; if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); }
  }
  const add = (tag, properties = {}, parent = null) => { const node = new Element(tag, properties); if (parent) parent.append(node); return node; };
  const select = selector => elements.filter(node => node.isConnected && node.matches(selector));
  for (const id of ['page','app-shell','breadcrumb-current','drawer-host','modal-host','toasts','connection-status','connection-text','auth-view','login-message']) add('div', { id });
  const body = add('body');
  context = vm.createContext({
    URLSearchParams, URL, Intl, Date, Number, String, JSON, Object, Array, Set, console,
    CSS: { escape: String },
    setTimeout(fn) { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    document: {
      querySelector: selector => select(selector)[0] || null,
      querySelectorAll: select, body, activeElement: null,
      documentElement: { clientWidth: 360, clientHeight: 640, dataset: {} },
      createElement: tag => add(tag),
      addEventListener(type, listener) { const listeners = events.get(type) || []; listeners.push(listener); events.set(type, listeners); },
    },
    window: { innerWidth: 360, innerHeight: 640, addEventListener() {} },
    history: { pushState(_state, _unused, hash) { context.location.hash = hash; }, replaceState(_state, _unused, hash) { context.location.hash = hash; } },
    location: { hash: '#/admin/crm' },
    localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    fetch: async (path, init) => {
      calls.push({ path, ...init });
      let reply = responses[path] ?? responses[String(path).split('?')[0]];
      if (typeof reply === 'function') reply = await reply(path, init);
      if (reply === undefined) throw new Error('Unmocked fixture request: ' + path);
      return { ok: !reply.__status || reply.__status < 400, status: reply.__status || 200, json: async () => reply };
    },
  });
  vm.runInContext(interactive + `
    globalThis.toastMessages = []; toast = message => globalThis.toastMessages.push(message);
    globalThis.ui = { S, statusClass, columnsMenu, recordColumnKeys, setRecordColumns,
      positionColumnsMenu, closeColumnsMenus, bindSearch, navigate, renderRecords,
      renderRecordDrawer, recordAssignmentHTML, changeRecordTab, captureRecordDrafts, recordAction,
      stubRoute(fn) { renderRoute = fn; },
      stubDrawer() { drawDrawer = (body,title,header) => { globalThis.drawer = {body,title,header}; }; bindRecordForms = () => {}; },
    };
  })();`, context);
  const ui = context.ui;
  ui.S.user = { id: 'sales-fixture', name: 'Sales Fixture', email: 'sales@fixture.invalid', role: 'sales' };
  ui.S.meta = { modules: ['leads','orders'].map(moduleFixture), teams: [{ key: 'sales', label: 'Sales Assistant', modules: ['leads','orders'] }] };
  ui.S.route = 'records/leads';
  ui.S.data = { kind: 'records', key: 'leads', cols: columns, rows: [{ id: 'lead-fixture', name: 'Fixture lead', status: 'new' }] };
  const dispatch = async (type, target, properties = {}) => {
    const event = { target, preventDefault() { this.defaultPrevented = true; }, ...properties };
    for (const listener of events.get(type) || []) await listener(event);
    return event;
  };
  return { ui, context, add, select, events, timers, calls, stored, dispatch,
    async flushTimers() { const pending = [...timers.values()]; timers.clear(); for (const fn of pending) await fn(); },
  };
}

function columnFixture(h) {
  const menu = h.add('details', { className: 'columns-menu', open: true, dataset: { columnsModule: 'leads' } });
  const summary = h.add('summary', {}, menu);
  const count = h.add('span', { dataset: { columnsCount: '' } }, summary);
  const panel = h.add('div', { className: 'columns-popover', scrollHeight: 520 }, menu);
  const inputs = columns.map(column => h.add('input', { checked: true, dataset: { column: column.key, module: 'leads' } }, panel));
  const showAll = h.add('button', { dataset: { action: 'columns-all', module: 'leads' } }, panel);
  const table = h.add('div', { id: 'record-table', scrollTop: 23, scrollLeft: 17 });
  const visible = h.add('span', { dataset: { visibleColumnsCount: '' } });
  return { menu, summary, count, panel, inputs, showAll, table, visible };
}

const drawerFixture = (h, assignedTo = '') => {
  h.ui.S.drawer = { type: 'record', module: 'leads', id: 'lead-fixture', tab: 'overview', data: {
    record: { id: 'lead-fixture', name: 'Fixture lead', workflow_status: 'unreviewed', workflow_assigned_to: assignedTo, workflow_assigned_name: assignedTo ? 'Current Owner' : '' },
    assignees: [{ id: 'sales-fixture', name: 'Sales Fixture', role: 'sales', is_active: 1 }, { id: 'other-fixture', name: 'Other Fixture', role: 'sales', is_active: 1 }],
  } };
  h.ui.stubDrawer();
  return h.ui.S.drawer;
};

test('column changes keep the menu, checkbox focus and table scroll without a data request', async () => {
  const h = harness(), f = columnFixture(h);
  f.inputs[1].checked = false; f.inputs[1].focus();
  await h.dispatch('change', f.inputs[1]);
  assert.equal(f.menu.open, true);
  assert.equal(h.context.document.activeElement, f.inputs[1]);
  assert.equal(f.count.textContent, '2/3');
  assert.equal(f.visible.textContent, '2 of 3 columns visible');
  assert.match(f.table.innerHTML, /Record ID/);
  assert.doesNotMatch(f.table.innerHTML, /<th scope="col">Name</);
  assert.equal(f.table.scrollTop, 23); assert.equal(f.table.scrollLeft, 17);
  assert.equal(h.calls.length, 0);
  assert.deepEqual(JSON.parse(h.stored.get('auapw.visibleColumns')).leads, ['id','status']);
});

test('successive column toggles and a nested Show all click work without closing the chooser', async () => {
  const h = harness(), f = columnFixture(h);
  for (const input of [f.inputs[1], f.inputs[2]]) { input.checked = false; await h.dispatch('change', input); }
  assert.equal(f.count.textContent, '1/3');
  const child = h.add('span', {}, f.showAll);
  await h.dispatch('click', child);
  assert.equal(f.menu.open, true); assert.equal(f.count.textContent, '3/3');
  assert.ok(f.inputs.every(input => input.checked));
  assert.match(f.table.innerHTML, /<th scope="col">Name</);
  assert.equal(h.calls.length, 0);
});

test('the last visible column stays enabled and malformed saved preferences recover', async () => {
  const h = harness(), f = columnFixture(h);
  for (const input of f.inputs) { input.checked = false; await h.dispatch('change', input); }
  assert.equal(f.inputs[2].checked, true);
  assert.equal(f.count.textContent, '1/3');
  for (const saved of [{ invalid: true }, 'name', [], ['missing'], ['name','name','missing']]) {
    h.ui.S.columns.leads = saved;
    const keys = Array.from(h.ui.recordColumnKeys(columns, 'leads'));
    assert.deepEqual(keys, Array.isArray(saved) && saved.includes('name') ? ['name'] : ['id','name','status']);
  }
});

test('a stale chooser cannot change another workspace or its table', async () => {
  const h = harness(), f = columnFixture(h);
  h.ui.S.route = 'records/orders'; h.ui.S.data.key = 'orders'; f.table.innerHTML = 'Current orders table';
  f.inputs[1].checked = false; await h.dispatch('change', f.inputs[1]);
  assert.equal(f.table.innerHTML, 'Current orders table');
  assert.equal(h.ui.S.columns.leads, undefined);
  assert.equal(h.stored.size, 0);
});

test('inside clicks keep Columns open; outside clicks and Escape close it with keyboard focus restored', async () => {
  const h = harness(), f = columnFixture(h);
  await h.dispatch('click', f.inputs[0]); assert.equal(f.menu.open, true);
  await h.dispatch('click', h.add('div')); assert.equal(f.menu.open, false);
  f.menu.open = true;
  const event = await h.dispatch('keydown', f.inputs[0], { key: 'Escape' });
  assert.equal(f.menu.open, false); assert.equal(event.defaultPrevented, true);
  assert.equal(h.context.document.activeElement, f.summary);
});

test('Columns remains within a 360px mobile viewport and flips upward near the bottom', () => {
  const h = harness(), f = columnFixture(h);
  f.summary.rect = { left: 12, right: 156, top: 510, bottom: 550 };
  h.ui.positionColumnsMenu(f.menu);
  const left = parseFloat(f.panel.style.left), width = parseFloat(f.panel.style.width);
  assert.ok(left >= 12 && left + width <= 348);
  assert.ok(parseFloat(f.panel.style.maxHeight) <= 370);
  assert.ok(parseFloat(f.panel.style.top) < f.summary.rect.top);
  assert.ok(parseFloat(f.panel.style.top) >= 12);
  assert.equal(f.panel.style.bottom, 'auto');
  assert.match(html, /\.columns-popover\{border-color:#789bad;position:fixed;z-index:70;max-width:calc\(100vw - 24px\);overscroll-behavior:contain\}/);
});

test('Columns fits the visible Android viewport while the on-screen keyboard is open', () => {
  const h = harness(), f = columnFixture(h);
  h.context.window.visualViewport = { width: 360, height: 280, offsetTop: 110, offsetLeft: 0 };
  f.summary.rect = { left: 190, right: 334, top: 350, bottom: 390 };
  h.ui.positionColumnsMenu(f.menu);
  const top = parseFloat(f.panel.style.top), height = parseFloat(f.panel.style.maxHeight);
  assert.ok(top >= 122);
  assert.ok(top + height <= 378);
  assert.ok(parseFloat(f.panel.style.left) + parseFloat(f.panel.style.width) <= 348);
});

test('a queued Leads search cannot change the Orders workspace after navigation', async () => {
  const h = harness();
  const input = h.add('input', { id: 'record-search', value: 'lead-only query', selectionStart: 15, selectionEnd: 15 });
  const searches = [];
  h.ui.bindSearch('#record-search', value => { searches.push(value); h.ui.S.search = value; });
  input.listeners.get('input')({ target: input });
  h.ui.stubRoute(() => {});
  await h.ui.navigate('records/orders');
  await h.flushTimers();
  assert.equal(h.ui.S.route, 'records/orders'); assert.equal(h.ui.S.search, '');
  assert.deepEqual(searches, []);
});

test('search completions do not steal focus from a newly opened record drawer', async () => {
  const h = harness();
  const input = h.add('input', { id: 'record-search', value: 'fixture', selectionStart: 2, selectionEnd: 5 });
  const close = h.add('button', { dataset: { action: 'close-drawer' } });
  let finish;
  h.ui.bindSearch('#record-search', () => new Promise(resolve => { finish = resolve; }));
  input.listeners.get('input')({ target: input });
  const pending = h.flushTimers();
  h.ui.S.drawer = { type: 'record' }; close.focus(); finish(); await pending;
  assert.equal(h.context.document.activeElement, close);
});

test('Enter searches once and preserves selection without a later duplicate timer', async () => {
  const h = harness();
  const input = h.add('input', { id: 'record-search', value: 'fixture', selectionStart: 2, selectionEnd: 5, selectionDirection: 'forward' });
  const searches = [];
  h.ui.bindSearch('#record-search', value => { searches.push(value); });
  input.listeners.get('input')({ target: input });
  let prevented = false;
  input.listeners.get('keydown')({ key: 'Enter', target: input, preventDefault() { prevented = true; } });
  await Promise.resolve(); await h.flushTimers();
  assert.deepEqual(searches, ['fixture']); assert.equal(prevented, true);
  assert.equal(input.selectionStart, 2); assert.equal(input.selectionEnd, 5);
});

test('source status filters retain current search input and cancel its old debounce', async () => {
  const h = harness({ '/api/records/leads': { rows: [], total: 0, columns } });
  const input = h.add('input', { id: 'record-search', value: 'unfinished query' });
  const status = h.add('select', { id: 'record-status', value: 'new' });
  h.add('select', { id: 'record-scope', value: 'all' });
  h.add('select', { id: 'record-period', value: 'all' });
  h.ui.S.request = 1; await h.ui.renderRecords('leads', 1);
  input.listeners.get('input')({ target: input });
  let renders = 0; h.ui.stubRoute(() => { renders++; });
  status.onchange({ target: status }); await h.flushTimers();
  assert.equal(h.ui.S.search, 'unfinished query'); assert.equal(h.ui.S.status, 'new'); assert.equal(renders, 1);
  assert.match(h.select('#page')[0].innerHTML, /Filter by source status/);
});

test('month selection keeps current search, resets pagination and shares the calendar filter with other record tabs', async () => {
  const h = harness({ '/api/records/leads': { rows: [], total: 0, columns } });
  const input = h.add('input', { id: 'record-search', value: 'transmission' });
  h.add('select', { id: 'record-status', value: '' });
  h.add('select', { id: 'record-scope', value: 'all' });
  const period = h.add('select', { id: 'record-period', value: 'last_month' });
  h.ui.S.request = 1; await h.ui.renderRecords('leads', 1);
  input.listeners.get('input')({ target: input });
  let renders = 0; h.ui.stubRoute(() => { renders++; });
  h.ui.S.page = 7; period.onchange({ target: period }); await h.flushTimers();
  assert.equal(h.ui.S.recordPeriod, 'last_month');
  assert.equal(h.ui.S.page, 1); assert.equal(h.ui.S.search, 'transmission');
  assert.equal(renders, 1); assert.match(h.context.location.hash, /period=last_month/);
  h.ui.navigate('records/orders'); assert.equal(h.ui.S.recordPeriod, 'last_month');
  h.ui.navigate('records/orders?period=this_month'); assert.equal(h.ui.S.recordPeriod, 'this_month');
});

test('ownership filter keeps typed search and month while switching to the personal queue', async () => {
  const h = harness({ '/api/records/leads': { rows: [], total: 0, columns } });
  const input = h.add('input', { id: 'record-search', value: 'gearbox' });
  h.add('select', { id: 'record-status', value: '' });
  h.add('select', { id: 'record-period', value: 'last_month' });
  const scope = h.add('select', { id: 'record-scope', value: 'mine' });
  h.ui.S.recordPeriod='last_month';h.ui.S.request=1;await h.ui.renderRecords('leads',1);
  input.listeners.get('input')({target:input});let renders=0;h.ui.stubRoute(()=>{renders++;});
  h.ui.S.page=4;scope.onchange({target:scope});await h.flushTimers();
  assert.equal(h.ui.S.recordScope,'mine');assert.equal(h.ui.S.recordPeriod,'last_month');
  assert.equal(h.ui.S.search,'gearbox');assert.equal(h.ui.S.page,1);assert.equal(renders,1);
  assert.match(h.context.location.hash,/scope=mine/);
  h.ui.navigate('records/orders?scope=all');assert.equal(h.ui.S.recordScope,'all');
});

test('Sales cannot see a reassignment form for another owner, and its own owner is selected', () => {
  const h = harness();
  let state = drawerFixture(h, 'other-fixture');
  assert.match(h.ui.recordAssignmentHTML(state), /Only a manager can reassign/);
  assert.doesNotMatch(h.ui.recordAssignmentHTML(state), /<form|detail-assignee/);
  state = drawerFixture(h, 'sales-fixture');
  const markup = h.ui.recordAssignmentHTML(state);
  assert.match(markup, /value="sales-fixture" selected/);
  assert.doesNotMatch(markup, /value="other-fixture"/);
});

test('manager assignment selects the existing owner and excludes inactive accounts', () => {
  const h = harness(); h.ui.S.user.role = 'manager';
  const state = drawerFixture(h, 'other-fixture');
  state.data.assignees.push({ id: 'inactive-fixture', name: 'Inactive', role: 'sales', is_active: 0 });
  const markup = h.ui.recordAssignmentHTML(state);
  assert.match(markup, /value="other-fixture" selected/);
  assert.doesNotMatch(markup, /inactive-fixture/);
});

test('clicking drawer tabs preserves notes, outcomes and assistant instructions in the current record only', async () => {
  const h = harness(), state = drawerFixture(h);
  const note = h.add('textarea', { id: 'record-note', value: 'Call customer <tomorrow>' });
  const status = h.add('select', { id: 'detail-status', value: 'in_progress' });
  const aiTab = h.add('button', { dataset: { drawerTab: 'ai' } });
  await h.dispatch('click', h.add('span', {}, aiTab));
  assert.equal(state.tab, 'ai'); assert.equal(state.drafts.note, note.value);
  note.remove(); status.remove();
  const instruction = h.add('textarea', { id: 'record-ai-instruction', value: 'Check engine fitment' });
  const overview = h.add('button', { dataset: { drawerTab: 'overview' } });
  await h.dispatch('click', overview);
  assert.match(h.context.drawer.body, /Call customer &lt;tomorrow&gt;<\/textarea>/);
  assert.match(h.context.drawer.body, /value="in_progress" selected/);
  instruction.remove();
  h.ui.changeRecordTab('ai');
  assert.match(h.context.drawer.body, /Check engine fitment<\/textarea>/);
  drawerFixture(h);
  h.ui.renderRecordDrawer();
  assert.doesNotMatch(h.context.drawer.body, /Call customer|Check engine fitment/);
  assert.equal(h.stored.size, 0, 'record drafts stay in memory');
});

test('keyboard drawer tabs preserve drafts and focus the selected tab', async () => {
  const h = harness(), state = drawerFixture(h);
  h.add('textarea', { id: 'record-note', value: 'Unsaved note' });
  const overview = h.add('button', { dataset: { drawerTab: 'overview' } });
  const activity = h.add('button', { dataset: { drawerTab: 'activity' } });
  const event = await h.dispatch('keydown', overview, { key: 'ArrowRight' });
  assert.equal(event.defaultPrevented, true); assert.equal(state.tab, 'activity');
  assert.equal(state.drafts.note, 'Unsaved note');
  assert.equal(h.context.document.activeElement, activity);
});

test('an outcome save preserves an unrelated note draft and rejects a duplicate in-flight action', async () => {
  let finish;
  const h = harness({ '/api/records/leads/lead-fixture/action': () => new Promise(resolve => { finish = resolve; }) });
  const state = drawerFixture(h);
  h.add('textarea', { id: 'record-note', value: 'Keep this unsaved note' });
  h.add('select', { id: 'detail-status', value: 'confirmed' });
  const form = h.add('form'), button = h.add('button', { type: 'submit' }, form);
  const pending = h.ui.recordAction(form, { action: 'set_status', status: 'confirmed' });
  await h.ui.recordAction(form, { action: 'set_status', status: 'confirmed' });
  assert.equal(h.calls.length, 1); assert.equal(button.disabled, true);
  finish({ record: { ...state.data.record, workflow_status: 'confirmed' } }); await pending;
  assert.equal(state.drafts.note, 'Keep this unsaved note');
  assert.equal(state.drafts.status, undefined);
  assert.match(h.context.drawer.body, /Keep this unsaved note/);
  assert.equal(button.disabled, false);
});

test('unpaid and partially-paid orders never receive a paid success badge', () => {
  const { ui } = harness();
  for (const status of ['unpaid','partially_paid','partially paid','partially-paid']) assert.equal(ui.statusClass(status), 'warn', status);
  assert.equal(ui.statusClass('paid'), 'good'); assert.equal(ui.statusClass('completed'), 'good');
});
