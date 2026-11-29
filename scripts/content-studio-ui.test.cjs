const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const resolve = name => name in dependencies ? dependencies[name] : name.startsWith('@/lib/') ? load(name.replace('@/', '') + '.ts') : require(name)
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(resolve, module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = load('lib/content-studio-policy.ts')
const productPolicy = load('lib/product-editor-policy.ts')
const models = load('lib/ai/model-presets.ts')
const TIME = '2026-11-28T15:00:00.000Z'
const ID = index => `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const TARGET = { kind: 'catalog', brand: 'ford', slug: 'fixture-engine' }
const VALUES = { title: 'Fixture Ford engine', description: 'Recorded source description.', price: 2500, images: [], category: 'Engine', model: 'Focus', year: '2018', availability: 'in_stock', quantity: 1, condition: 'Used', brand: 'ford', excludeFromFeed: false }
function run(options = {}) {
  const format = options.format || 'buyer_guide', target = options.target || TARGET
  const facts = { make: 'Ford', model: format === 'listing' ? 'Focus' : null, year: format === 'listing' ? '2018' : null, part: 'Engine', condition: format === 'listing' ? 'Used' : null, vin: null, mileage: null, engine: null, transmission: null, warranty: null }
  const evidence = { kind: format === 'listing' ? 'product' : 'demand', label: 'Synthetic source evidence', sourceUrl: format === 'listing' ? productPolicy.productEditorPath(target) : '/admin/sales?view=quotes&search=Ford', fingerprint: 'c'.repeat(64), facts, checkedAt: TIME, ...(format === 'listing' ? { product: { target, version: 'a'.repeat(64), values: { ...VALUES } } } : { topic: { brand: 'ford', part: 'engine', days: 90, enquiries: 4 } }) }
  const item = { id: ID(80), revision: ID(81), format, engine: 'template', model: null, audience: 'customer', status: 'pending_review', actorName: 'Fixture administrator', reviewedBy: null, reviewReason: null, createdAt: TIME, updatedAt: TIME, evidence, draft: policy.renderContentDraft(evidence, format), error: null, productEditorUrl: format === 'listing' ? productPolicy.productEditorPath(target) : null, publicUrl: null, publicationNote: format === 'listing' ? 'Saves to a private product draft. Publish separately in the product editor.' : 'Approval and public publication are separate actions.', ...options }
  delete item.target
  if (item.status === 'published') item.publicUrl = `/parts-guides/${item.id}`
  return item
}
function snapshot(runs = [run()], page = 1) {
  return { runs, page, hasMore: false, checkedAt: TIME, templates: [{ id: 'callback', label: 'Callback draft', text: 'Hello [customer]. Please confirm [part].' }], contactConfiguration: { primaryPhone: '+1 555 010 0100', secondaryPhone: null, address: null, note: 'Synthetic test configuration. Nothing is sent.' } }
}
const backlog = () => ({ checkedAt: TIME, days: 90, population: 'Operational enquiries exclude confirmed test records.', topics: [{ brand: 'ford', brandLabel: 'Ford', part: 'engine', enquiries: 4, latestAt: TIME, sourceUrl: '/admin/sales?view=quotes&search=Ford' }], limit: 30, note: 'Recorded requests are not sales or confirmed stock.' })
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
function nodes(value) { if (Array.isArray(value)) return value.flatMap(nodes); if (!value || typeof value !== 'object') return []; return [value, ...nodes(value.props?.children)] }
function words(value) { if (Array.isArray(value)) return value.map(words).join(' '); if (value == null || typeof value === 'boolean') return ''; return typeof value === 'object' ? words(value.props?.children) : String(value) }
const normalized = value => words(value).replace(/\s+/g, ' ').trim()
function expand(value) { if (Array.isArray(value)) return value.map(expand); if (!value || typeof value !== 'object') return value; if (typeof value.type === 'function') return expand(value.type(value.props)); return { ...value, props: { ...value.props, children: expand(value.props?.children) } } }
function harness(handler, props = {}) {
  const slots = [], effects = [], requests = []
  let cursor = 0, requestId = 0, tree
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, fn }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { const old = slots[i], next = { deps }; slots[i] = next; effects.push(() => { old?.cleanup?.(); next.cleanup = fn() }) } },
  }
  const jsx = (type, props, key) => ({ type, props, key })
  const component = load('components/admin/content-studio-client.tsx', { react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, 'next/link': { default: 'a' }, 'lucide-react': new Proxy({}, { get: (_, name) => `icon-${String(name)}` }), '@/components/admin/assistant-panel': { AssistantPanel: 'assistant' }, '@/components/order-operations/shared': load('components/order-operations/shared.tsx', { 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, 'next/link': { default: 'a' }, 'lucide-react': new Proxy({}, { get: (_, name) => `icon-${String(name)}` }) }) }, {
    crypto: { randomUUID: () => ID(++requestId) }, fetch: async (url, init = {}) => { const request = { url, ...init, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined }; requests.push(request); return handler(request, requests) },
  })
  function render() { cursor = 0; tree = expand(component.ContentStudioClient({ brands: [{ slug: 'ford', label: 'Ford' }], ...props })); return tree }
  async function settle() { for (let i = 0; i < 3; i++) { render(); for (const effect of effects.splice(0)) effect(); await new Promise(resolve => setImmediate(resolve)) } return render() }
  const button = (name, index = 0) => { const found = nodes(render()).filter(node => node.type === 'button' && normalized(node) === name)[index]; assert.ok(found, `Missing button: ${name}`); return found }
  const control = name => { const label = nodes(render()).find(node => node.type === 'label' && normalized(node).startsWith(name)); assert.ok(label, `Missing field: ${name}`); return nodes(label).find(node => ['input', 'select', 'textarea'].includes(node.type)) }
  return { requests, render, settle, button, control, text: () => normalized(render()), nodes: () => nodes(render()), async click(name, index) { const item = button(name, index); assert.ok(!item.props.disabled, `${name} is disabled`); item.props.onClick?.(); return settle() }, async change(name, value) { control(name).props.onChange({ target: { value } }); return settle() }, async submit() { const form = nodes(render()).find(node => node.type === 'form'); assert.ok(form, 'Missing generation form'); form.props.onSubmit({ preventDefault() {} }); return settle() } }
}
function readResponse(request, current = run()) {
  const params = new URL(request.url, 'https://portal.test').searchParams
  if (params.get('view') === 'run') return json({ run: current })
  if (params.get('view') === 'events') return json({ events: [{ id: ID(600), action: 'generation_completed', actorName: 'Fixture administrator', createdAt: TIME, detail: { sourceFingerprint: current.evidence.fingerprint } }], limit: 100 })
  if (params.get('view') === 'backlog') return json(backlog())
  return json(snapshot([current], Number(params.get('page') || 1)))
}

test('content queue, run, audit, backlog and templates only read; missing source facts remain unknown', async () => {
  const ui = harness(request => readResponse(request)); await ui.settle(); await ui.click('Open draft')
  assert.match(ui.text(), /VIN Not recorded/); assert.match(ui.text(), /Mileage Not recorded/); assert.match(ui.text(), /Unit warranty terms Not recorded/)
  assert.match(ui.text(), /Unit mileage is not established/)
  await ui.click('Read generation & publication history'); await ui.click('Demand backlog'); await ui.click('Response templates')
  assert.ok(ui.requests.length >= 4)
  assert.ok(ui.requests.every(request => request.method === 'GET' && request.cache === 'no-store'))
  assert.ok(ui.nodes().filter(node => node.type === 'a').every(node => node.props.href.startsWith('/admin/')))
  assert.ok(ui.nodes().some(node => node.type === 'a' && node.props.href === '/admin/products'))
  assert.ok(ui.nodes().some(node => node.type === 'textarea' && node.props.readOnly))
  assert.doesNotMatch(ui.text(), /Message sent|Send now|95%/)
})

test('unavailable or incomplete reads do not fabricate empty queues or zero enquiry counts', async () => {
  for (const body of [{ error: 'Content storage unavailable.' }, { runs: [], templates: [] }]) {
    const ui = harness(() => json(body)); await ui.settle()
    assert.match(ui.text(), /queue is unavailable/)
    assert.doesNotMatch(ui.text(), /No generated content is recorded yet/)
    await ui.click('Demand backlog')
    assert.match(ui.text(), /Content storage unavailable|Demand backlog is unavailable/)
    assert.doesNotMatch(ui.text(), /0 Recorded enquiries|No qualifying recorded topics/)
    assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  }
})

test('draft generation binds exact product fields and rejects unsupported models or malformed targets before any write', async () => {
  const ui = harness(request => {
    if (request.method === 'GET') return json(snapshot([]))
    const item = run({ format: 'listing', id: request.body.requestId, engine: request.body.engine, model: request.body.engine === 'ai' ? request.body.model : null, target: request.body.target })
    return json({ success: true, requestId: request.body.requestId, run: item })
  }, { initialTarget: TARGET })
  await ui.settle(); await ui.change('Exact product slug', '../other')
  await ui.submit(); assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  await ui.change('Exact product slug', TARGET.slug); await ui.change('Writing assistance', 'ai'); await ui.change('Assistant mode', 'unsupported/model')
  await ui.submit(); assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  assert.match(ui.text(), /Choose a supported model/)
  await ui.change('Assistant mode', models.ADMIN_AI_MODEL_PRESETS[0].model); await ui.submit()
  const sent = ui.requests.find(request => request.method === 'POST').body
  assert.equal(sent.action, 'generate'); assert.equal(sent.format, 'listing'); assert.deepEqual(sent.target, TARGET)
  assert.equal(sent.model, models.ADMIN_AI_MODEL_PRESETS[0].model); assert.equal(sent.audience, 'customer')
  assert.match(ui.text(), /Saved run: pending review/)
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
})

test('approval and publication each require their own explicit reviewed action and fresh revision', async () => {
  let current = run()
  const ui = harness(request => {
    if (request.method === 'GET') return readResponse(request, current)
    current = run({ ...current, revision: ID(request.body.action === 'approve' ? 82 : 83), status: request.body.action === 'approve' ? 'approved' : 'published', reviewedBy: 'Fixture reviewer', reviewReason: request.body.reason })
    return json({ success: true, requestId: request.body.requestId, run: current })
  })
  await ui.settle(); await ui.click('Open draft')
  assert.ok(ui.button('Approve this draft').props.disabled)
  assert.doesNotMatch(ui.text(), /Publish approved page/)
  await ui.change('Review note', 'Checked source facts and unknown fields'); await ui.click('Approve this draft')
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
  assert.ok(ui.button('Publish approved page').props.disabled)
  await ui.change('Review note', 'Approved this exact guide for the company site'); await ui.click('Publish approved page')
  const writes = ui.requests.filter(request => request.method === 'POST')
  assert.deepEqual(writes.map(request => request.body.action), ['approve', 'publish_page'])
  assert.equal(writes[0].body.expectedRevision, ID(81)); assert.equal(writes[1].body.expectedRevision, ID(82))
  assert.notEqual(writes[0].body.requestId, writes[1].body.requestId)
  assert.ok(ui.nodes().some(node => node.type === 'a' && node.props.href === `/parts-guides/${current.id}` && !node.props.target))
})

test('a listing approval exposes a private product-draft save, never direct guide publication', async () => {
  let current = run({ format: 'listing', status: 'approved' })
  const ui = harness(request => {
    if (request.method === 'GET') return readResponse(request, current)
    current = run({ ...current, status: 'saved_draft', revision: ID(82) })
    return json({ success: true, requestId: request.body.requestId, run: current })
  })
  await ui.settle(); await ui.click('Open draft')
  assert.doesNotMatch(ui.text(), /Publish approved page/)
  await ui.change('Review note', 'Preserve source pricing and save reviewed copy'); await ui.click('Save to product draft')
  assert.equal(ui.requests.find(request => request.method === 'POST').body.action, 'save_product_draft')
  assert.match(ui.text(), /Saved run: saved draft/)
  assert.ok(ui.nodes().some(node => node.type === 'a' && node.props.href === productPolicy.productEditorPath(TARGET)))
  assert.doesNotMatch(ui.text(), /Open published guide/)
})

test('unknown writes survive read-only run checks, block new actions, and retain an identical retry payload', async () => {
  let attempts = 0, current = run()
  const ui = harness(request => {
    if (request.method === 'GET') return readResponse(request, current)
    current = run({ id: request.body.requestId, format: request.body.format })
    if (++attempts === 1) throw new Error('Connection lost after generation')
    return json({ success: true, requestId: request.body.requestId, run: current })
  })
  await ui.settle(); await ui.click('Create content'); await ui.change('Content format', 'buyer_guide')
  const staleSubmit = ui.nodes().find(node => node.type === 'form').props.onSubmit
  await ui.submit()
  assert.ok(ui.button('Generate private draft').props.disabled)
  await ui.click('Check saved run')
  assert.ok(ui.button('Retry exact request')); assert.ok(ui.button('Check saved run'))
  assert.match(ui.text(), /Reading a run does not acknowledge this action/)
  staleSubmit({ preventDefault() {} }); await ui.settle()
  assert.equal(attempts, 1)
  await ui.click('Retry exact request')
  const writes = ui.requests.filter(request => request.method === 'POST')
  assert.equal(writes.length, 2); assert.deepEqual(writes[0].body, writes[1].body)
  assert.doesNotMatch(ui.text(), /Retry exact request/)
  assert.match(ui.text(), /Saved run: pending review/)
})

test('invalid success receipts cannot acknowledge another run, product, format, or selected model', async () => {
  for (const invalid of [
    item => ({ ...item, id: ID(999) }),
    item => run({ ...item, format: 'buyer_guide', evidence: run().evidence, productEditorUrl: null, draft: run().draft }),
    item => run({ ...item, target: { ...TARGET, slug: 'different-unit' }, evidence: run({ format: 'listing', target: { ...TARGET, slug: 'different-unit' } }).evidence, productEditorUrl: '/admin/products/ford/different-unit' }),
    item => ({ ...item, model: models.ADMIN_AI_MODEL_PRESETS[1].model }),
    item => ({ id: item.id, revision: item.revision, evidence: item.evidence, status: item.status }),
  ]) {
    const ui = harness(request => request.method === 'GET' ? json(snapshot([])) : json({ success: true, requestId: request.body.requestId, run: invalid(run({ format: 'listing', id: request.body.requestId, engine: 'ai', model: models.ADMIN_AI_MODEL_PRESETS[0].model })) }), { initialTarget: TARGET })
    await ui.settle(); await ui.change('Writing assistance', 'ai'); await ui.change('Assistant mode', models.ADMIN_AI_MODEL_PRESETS[0].model); await ui.submit()
    assert.match(ui.text(), /exact action and source/); assert.ok(ui.button('Retry exact request'))
    assert.ok(ui.button('Generate private draft').props.disabled); assert.doesNotMatch(ui.text(), /Saved run:/)
  }
})

test('unsafe links or invented source fact values are rejected before they become actionable content', async () => {
  for (const invalid of [
    item => ({ ...item, evidence: { ...item.evidence, sourceUrl: '//outside.example/record' } }),
    item => ({ ...item, evidence: { ...item.evidence, sourceUrl: '/admin/../../outside' } }),
    item => ({ ...item, publicUrl: 'javascript:alert(1)' }),
    item => ({ ...item, draft: { ...item.draft, facts: item.draft.facts.map(fact => fact.field === 'mileage' ? { ...fact, value: '12000 guaranteed miles' } : fact) } }),
  ]) {
    const ui = harness(() => json(snapshot([invalid(run())]))); await ui.settle()
    assert.match(ui.text(), /queue is unavailable/)
    assert.doesNotMatch(ui.text(), /Open draft|12000 guaranteed miles/)
    assert.ok(ui.nodes().filter(node => node.type === 'a').every(node => node.props.href.startsWith('/admin/')))
  }
})

test('opening a different missing or wrong-ID run clears the older actionable review', async () => {
  const first = run(), second = run({ id: ID(90), revision: ID(91) })
  const ui = harness(request => {
    const params = new URL(request.url, 'https://portal.test').searchParams
    if (params.get('view') === 'run') return json({ run: first })
    return json(snapshot([first, second]))
  })
  await ui.settle(); await ui.click('Open draft'); await ui.change('Review note', 'Verified the first source')
  assert.ok(!ui.button('Approve this draft').props.disabled)
  await ui.click('Open draft', 1)
  assert.match(ui.text(), /exact saved run could not be verified/)
  assert.doesNotMatch(ui.text(), /Approve this draft|Publish approved page/)
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
})

test('a rejected stale source never reports publication or traps the administrator in retry mode', async () => {
  const current = run({ status: 'approved' })
  const ui = harness(request => request.method === 'GET' ? readResponse(request, current) : json({ error: 'The source changed. Generate and review a fresh draft.', code: 'CONTENT_SOURCE_CHANGED' }, 409))
  await ui.settle(); await ui.click('Open draft'); await ui.change('Review note', 'Reviewed the source before publishing'); await ui.click('Publish approved page')
  assert.match(ui.text(), /source changed/)
  assert.doesNotMatch(ui.text(), /Saved run: published|Open published guide|Retry exact request/)
  assert.ok(!ui.button('Refresh queue').props.disabled)
})

test('a confirmed failed product handoff reports its error and permits a fresh run without claiming a save', async () => {
  let current = run({ format: 'listing', status: 'approved' })
  const ui = harness(request => {
    if (request.method === 'GET') return readResponse(request, current)
    current = run({ ...current, status: 'failed', revision: ID(82), error: 'The source product changed. No product draft was saved.' })
    return json({ success: true, requestId: request.body.requestId, run: current })
  })
  await ui.settle(); await ui.click('Open draft'); await ui.change('Review note', 'Reviewed the exact copy'); await ui.click('Save to product draft')
  assert.match(ui.text(), /Saved run: failed/)
  assert.match(ui.text(), /No product draft was saved/)
  assert.doesNotMatch(ui.text(), /Saved run: saved draft|Retry exact request|Open published guide/)
  assert.ok(!ui.button('Create content').props.disabled)
})

test('every content queue cell opens its exact run through GET without approving, publishing or editing metadata', async () => {
  const ui = harness(request => readResponse(request)); await ui.settle()
  for (let index = 0; index < 5; index++) {
    const cell = ui.nodes().filter(node => node.type === 'td')[index]
    const controls = nodes(cell).filter(node => node.type === 'button' || node.type === 'a')
    assert.equal(controls.length, 1, 'No nested controls in a data cell')
    controls[0].props.onClick(); await ui.settle()
    const request = ui.requests.at(-1)
    assert.equal(request.method, 'GET')
    assert.equal(new URL(request.url, 'https://portal.test').searchParams.get('runId'), run().id)
    assert.match(ui.text(), /Saved run identity · read only/)
    assert.ok(ui.text().includes(run().revision))
    assert.match(ui.text(), /Saved metadata and source-bound draft facts are read only/)
    assert.ok(ui.button('Approve this draft').props.disabled)
    assert.equal(ui.nodes().some(node => node.type === 'button' && normalized(node) === 'Publish approved page'), false)
  }
  assert.ok(ui.requests.every(request => request.method === 'GET'))
})

test('content tabs switch actual panels and demand counts link only to verified internal evidence', async () => {
  const ui = harness(request => readResponse(request)); await ui.settle()
  for (const [view, tabName] of [['generate', 'Create content'], ['backlog', 'Demand backlog'], ['templates', 'Response templates'], ['queue', 'Approval queue']]) {
    await ui.click(tabName)
    assert.equal(ui.nodes().find(node => node.props?.role === 'tab' && node.props['aria-selected']).props.id, `content-tab-${view}`)
    assert.equal(ui.nodes().find(node => node.props?.role === 'tabpanel').props['aria-labelledby'], `content-tab-${view}`)
    if (view === 'backlog') {
      const evidence = ui.nodes().find(node => node.type === 'a' && node.props['aria-label']?.startsWith('Read the 4 recorded'))
      assert.equal(evidence.props.href, backlog().topics[0].sourceUrl)
    }
  }
  assert.ok(ui.requests.every(request => request.method === 'GET'))
})
