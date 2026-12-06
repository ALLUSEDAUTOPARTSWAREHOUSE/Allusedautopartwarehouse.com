const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID, createHash } = require('node:crypto')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })
function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports, ...Object.values(globals))
  return module.exports
}
const access = load('lib/staff-access.ts')
const policy = load('lib/knowledge-policy.ts', { '@/lib/staff-access': access })
const importer = load('lib/knowledge-import.ts', { '@/lib/knowledge-policy': policy })
const productPolicy = load('lib/product-editor-policy.ts')
const helpers = load('components/knowledge/portal-helpers.ts', { '@/lib/knowledge-policy': policy, '@/lib/product-editor-policy': productPolicy })
const TIME = '2026-11-28T18:00:00.000Z'
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(typeof tree.type === 'function' ? tree.type(tree.props) : null, type), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  return typeof tree.type === 'function' ? text(tree.type(tree.props)) : text(tree.props?.children)
}
function hookState() {
  const slots = [], effects = []
  let cursor = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => value === b[i])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { const previous = slots[i]; const entry = { deps, cleanup: null }; slots[i] = entry; effects.push(() => { previous?.cleanup?.(); entry.cleanup = fn() }) } },
  }
  return { react, render(fn) { cursor = 0; return fn() }, effects() { for (const fn of effects.splice(0)) fn() }, cleanup() { for (const slot of slots) slot?.cleanup?.() } }
}
const settings = () => ({ title: 'Original FAQ and rebuttal', category: 'sales_objections', partType: 'general', brand: null, audience: ['sales_agent', 'support_team'] })
function receipt(body, id = randomUUID()) {
  return { requestId: body.requestId, intent: 'create_draft', message: 'Private draft saved', document: { id, origin: 'managed', version: 'a'.repeat(64), status: 'draft', values: structuredClone(body.values), draft: structuredClone(body.values), updatedAt: TIME, publishedAt: null } }
}
function uploadFixture(handler) {
  const hooks = hookState(), requests = [], blobs = [], downloads = [], revoked = [], listeners = new Map()
  const module = load('components/knowledge/knowledge-upload.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'next/link': { default: 'Link' },
    'lucide-react': { Download: 'Download', FileUp: 'FileUp', RefreshCw: 'RefreshCw', ShieldCheck: 'ShieldCheck' },
    '@/lib/knowledge-policy': policy, '@/lib/knowledge-import': importer,
    './portal-helpers': { ...helpers, portalRequest: async (url, body) => { const call = { url, body: body && structuredClone(body) }; requests.push(call); if (handler) { const result = handler(call, requests); if (result !== undefined) return result }; return body ? receipt(body) : { storageReady: true, page: 1, articles: [] } } },
  }, {
    window: { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) },
    URL: { createObjectURL(blob) { blobs.push(blob); return `blob:upload-${blobs.length}` }, revokeObjectURL(url) { revoked.push(url) } },
    document: { createElement(name) { assert.equal(name, 'a'); const link = { click() { downloads.push({ href: link.href, download: link.download }) } }; return link } },
    setTimeout(fn) { fn(); return 0 },
  })
  const render = () => hooks.render(() => module.KnowledgeUploadPanel({ brands: [{ slug: 'ford', label: 'Ford' }] }))
  const flush = async () => { hooks.effects(); await new Promise(resolve => setImmediate(resolve)); render(); hooks.effects() }
  async function waitFor(predicate) { for (let i = 0; i < 200; i++) { await flush(); if (predicate(render())) return }; assert.fail('Upload UI did not settle into the expected state') }
  const button = label => { const found = nodes(render(), 'button').find(node => typeof label === 'string' ? text(node).trim() === label : label.test(text(node))); assert.ok(found, `button ${label}`); return found }
  return {
    render, requests, blobs, downloads, revoked, listeners, flush, waitFor, button, cleanup: hooks.cleanup,
    async load() { render(); await flush() },
    change(name, value) { const field = [...nodes(render(), 'input'), ...nodes(render(), 'select')].find(node => node.props.name === name); assert.ok(field, name); field.props.onChange({ target: typeof value === 'boolean' ? { checked: value } : { value } }) },
    async prepare(content, name = 'original.md') {
      nodes(render(), 'input').find(node => node.props.name === 'knowledgeFile').props.onChange({ target: { files: [new File([typeof content === 'string' ? new TextEncoder().encode(content) : content], name)] } })
      button('Prepare and review complete file').props.onClick()
      await waitFor(tree => nodes(tree, 'pre').length > 0 || nodes(tree, 'p').some(node => node.props.role === 'alert'))
    },
    async click(label) { button(label).props.onClick(); await flush() },
    async upload() { button(/Save all .*sections as private drafts|Retry \/ continue this exact upload/).props.onClick(); await waitFor(tree => !nodes(tree, 'button').some(node => /Saving and checking each section/.test(text(node)))) },
  }
}

test('upload preparation preserves every byte of valid UTF-8 BOM, spacing, CRLF, non-BMP characters and literal CSV/JSON', async () => {
  const original = '\uFEFF  Question,answer\r\n' + '"line one\r\nline two","keep  every  space 🚗"\r\n'.repeat(700) + '\r\n  final line  \r\n'
  const bytes = new TextEncoder().encode(original), plan = await importer.prepareKnowledgeUpload('whole.csv', bytes, settings())
  assert.ok(plan.sections.length > 1); assert.equal(plan.text, original); assert.equal(plan.sections.map(section => section.values.content).join(''), original)
  assert.deepEqual(new TextEncoder().encode(plan.text), bytes)
  assert.equal(plan.sha256, createHash('sha256').update(bytes).digest('hex'))
  for (const section of plan.sections) { assert.ok(section.values.content.length <= 12000); assert.equal(policy.knowledgeValuesSchema.parse(section.values).content, section.values.content); assert.match(section.values.sourceLabel, new RegExp(plan.sha256)) }
  const json = '  {\r\n  "full": "text", "not": "parsed"\r\n}\r\n'
  assert.equal((await importer.prepareKnowledgeUpload('whole.json', new TextEncoder().encode(json), settings())).text, json)
})

test('invalid encoding, binary nulls, unsupported files and oversized uploads stop without truncating or preparing partial sections', async () => {
  for (const [name, bytes, expected] of [
    ['file.txt', new Uint8Array([0xc3, 0x28]), /not valid UTF-8/], ['file.txt', new Uint8Array([65, 0, 66]), /null character/],
    ['file.pdf', new TextEncoder().encode('Words'), /Export Word, PDF or Excel/], ['file.txt', new Uint8Array(1024 * 1024 + 1).fill(65), /nothing is truncated/],
  ]) await assert.rejects(importer.prepareKnowledgeUpload(name, bytes, settings()), expected)
  const ui = uploadFixture(); await ui.load(); await ui.prepare(new Uint8Array([0xc3, 0x28]), 'invalid.txt')
  assert.match(text(ui.render()), /no replacement characters were inserted/); assert.equal(ui.requests.some(call => call.body), false)
})

test('a valid one-MiB line-aware document keeps all 123 sections rather than rejecting or losing its tail', async () => {
  const original = ('x'.repeat(8500) + '\n').repeat(123), bytes = new TextEncoder().encode(original)
  assert.equal(bytes.byteLength, 1045623); assert.ok(bytes.byteLength < importer.KNOWLEDGE_UPLOAD_MAX_BYTES)
  const plan = await importer.prepareKnowledgeUpload('complete.txt', bytes, settings())
  assert.equal(plan.sections.length, 123)
  assert.ok(plan.sections.every(section => section.values.content.length <= 12000))
  assert.equal(plan.sections.map(section => section.values.content).join(''), original)
  assert.equal(plan.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.match(plan.sections.at(-1).values.sourceLabel, /section 123\/123/)
})

test('an oversized selected file is rejected before its bytes are allocated or any section is sent', async () => {
  let reads = 0
  const ui = uploadFixture(); await ui.load()
  const file = { name: 'oversize.txt', size: importer.KNOWLEDGE_UPLOAD_MAX_BYTES + 1, async arrayBuffer() { reads++; throw new Error('Must not read oversized input') } }
  nodes(ui.render(), 'input').find(node => node.props.name === 'knowledgeFile').props.onChange({ target: { files: [file] } })
  ui.button('Prepare and review complete file').props.onClick()
  await ui.waitFor(tree => nodes(tree, 'p').some(node => node.props.role === 'alert'))
  assert.equal(reads, 0); assert.equal(ui.requests.some(call => call.body), false)
  assert.match(text(ui.render()), /Nothing was read or truncated/)
})

test('complete-file review and explicit confirmation precede sequential private-draft saves with no publication action', async () => {
  const original = '  FAQ: exact copy\r\n' + 'Preserve this answer and rebuttal.\r\n'.repeat(800) + '  end  ', ui = uploadFixture()
  await ui.load(); await ui.prepare(original)
  assert.equal(nodes(ui.render(), 'pre')[0].props.children, original)
  assert.equal(ui.requests.some(call => call.body), false)
  await ui.upload(); assert.equal(ui.requests.some(call => call.body), false, 'An unconfirmed upload cannot write even if its handler is invoked')
  ui.change('confirmUpload', true); await ui.upload()
  const writes = ui.requests.filter(call => call.body)
  assert.ok(writes.length >= 3); assert.equal(writes.map(call => call.body.values.content).join(''), original)
  assert.ok(writes.every(call => call.url === '/api/admin/knowledge' && call.body.intent === 'create_draft'))
  assert.equal(new Set(writes.map(call => call.body.requestId)).size, writes.length)
  assert.match(text(ui.render()), /saved content matches the original text and SHA-256/)
  assert.equal(nodes(ui.render(), 'Link').length, writes.length); assert.ok(nodes(ui.render(), 'Link').every(link => /^\/admin\/knowledge\?edit=/.test(link.props.href) && link.props.target === undefined))
  assert.equal(ui.listeners.has('beforeunload'), false, 'Verified completion removes the unfinished-upload warning')
})

test('an uncertain section response stops subsequent sections and retries the identical request without rewriting acknowledged sections', async () => {
  const saved = new Map(); let firstUnknown = true
  const ui = uploadFixture(call => {
    if (!call.body) return
    const prior = saved.get(call.body.requestId)
    if (prior) return { ...prior, duplicate: true }
    const result = receipt(call.body); saved.set(call.body.requestId, result)
    if (saved.size === 2 && firstUnknown) { firstUnknown = false; throw TypeError('response lost after commit') }
    return result
  })
  const original = 'Section content\r\n'.repeat(2000)
  await ui.load(); await ui.prepare(original); ui.change('confirmUpload', true); await ui.upload()
  const first = ui.requests.filter(call => call.body)
  assert.equal(first.length, 2); assert.equal(nodes(ui.render(), 'Link').length, 1); assert.match(text(ui.render()), /1\/3 sections have exact acknowledgments/)
  assert.equal(ui.listeners.has('beforeunload'), true)
  let prevented = false; const event = { preventDefault() { prevented = true } }; ui.listeners.get('beforeunload')(event); assert.equal(prevented, true)
  await ui.upload()
  const writes = ui.requests.filter(call => call.body)
  assert.equal(writes.length, 4); assert.deepEqual(writes[1].body, writes[2].body)
  assert.equal(writes.filter(call => call.body.requestId === writes[0].body.requestId).length, 1)
  assert.equal(saved.size, 3); assert.equal([...saved.values()].map(result => result.document.draft.content).join(''), original)
  assert.match(text(ui.render()), /All\s+3\s*\/\s*3\s+sections were acknowledged/)
})

test('busy upload guard prevents parallel sends and settings remain frozen after the first section starts', async () => {
  let release, body
  const pending = new Promise(resolve => { release = resolve })
  const ui = uploadFixture(call => { if (call.body) { body = call.body; return pending } })
  await ui.load(); await ui.prepare('Exact private text'); ui.change('confirmUpload', true)
  const button = ui.button(/Save all/); button.props.onClick(); button.props.onClick(); await ui.flush()
  assert.equal(ui.requests.filter(call => call.body).length, 1)
  assert.equal(nodes(ui.render(), 'fieldset')[0].props.disabled, true)
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'confirmUpload').props.disabled, true)
  release(receipt(body)); await ui.waitFor(tree => /All\s+1\s*\/\s*1\s+sections/.test(text(tree)))
})

test('wrong request, changed text or published receipts are not counted as saved and never skip to the next section', async () => {
  for (const alter of [result => ({ ...result, requestId: randomUUID() }), result => ({ ...result, document: { ...result.document, draft: { ...result.document.draft, content: result.document.draft.content.trim() } } }), result => ({ ...result, document: { ...result.document, status: 'published', publishedAt: TIME } })]) {
    const ui = uploadFixture(call => call.body ? alter(receipt(call.body)) : undefined)
    await ui.load(); await ui.prepare('  exact text with spaces\n'.repeat(1000)); ui.change('confirmUpload', true); await ui.upload()
    assert.equal(ui.requests.filter(call => call.body).length, 1); assert.equal(nodes(ui.render(), 'Link').length, 0)
    assert.match(text(ui.render()), /did not return an exact saved-text acknowledgment/); assert.doesNotMatch(text(ui.render()), /All \d+\/\d+ sections were acknowledged/)
  }
})

test('duplicate article IDs across sections stop the upload instead of losing earlier content', async () => {
  const id = randomUUID(), ui = uploadFixture(call => call.body ? receipt(call.body, id) : undefined)
  await ui.load(); await ui.prepare('Question and answer\n'.repeat(1500)); ui.change('confirmUpload', true); await ui.upload()
  assert.equal(ui.requests.filter(call => call.body).length, 2); assert.equal(nodes(ui.render(), 'Link').length, 1)
  assert.match(text(ui.render()), /Two sections returned the same article/); assert.doesNotMatch(text(ui.render()), /saved content matches the original text and SHA-256/)
})

test('storage readiness failure blocks uploads and the original download preserves exact bytes', async () => {
  const blocked = uploadFixture(() => ({ storageReady: false, page: 1, articles: [] })); await blocked.load()
  assert.equal(nodes(blocked.render(), 'fieldset')[0].props.disabled, true); assert.match(text(blocked.render()), /storage is not ready/)
  assert.equal(blocked.requests.some(call => call.body), false)
  const original = '\uFEFF  exact\r\ntext 🚗\r\n', ui = uploadFixture(); await ui.load(); await ui.prepare(original, 'source.csv'); await ui.click('Download exact original text')
  assert.equal(ui.downloads[0].download, 'source.csv'); assert.equal(ui.revoked[0], ui.downloads[0].href)
  assert.deepEqual(new Uint8Array(await ui.blobs[0].arrayBuffer()), new TextEncoder().encode(original)); assert.equal(ui.requests.some(call => call.body), false)
})

function revision() {
  const values = { ...settings(), content: '  Complete saved FAQ\r\nEvery line stays here.\r\n  ', summary: 'Recorded content', sourceLabel: 'Approved internal reference' }, document = receipt({ requestId: randomUUID(), values }).document
  return { id: randomUUID(), articleId: document.id, actor: { id: 'staff-admin', name: 'Recorded Author', email: 'author@example.test', role: 'sales_agent' }, intent: 'create_draft', previousVersion: null, nextVersion: document.version, createdAt: TIME, document }
}
function historyFixture() {
  const hooks = hookState(), event = revision(), reads = [], swrKeys = []
  let articleId = event.articleId, state = { data: { events: [event], articleId, page: 1, pageSize: 20, hasMore: true, checkedAt: TIME }, error: null, isLoading: false, isValidating: false }, response = state.data
  const module = load('components/knowledge/knowledge-history.tsx', {
    react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'next/link': { default: 'Link' },
    swr: { default: (url, fetcher, options) => { swrKeys.push({ url, options }); return { ...state, mutate: async () => { reads.push(url) } } } },
    'lucide-react': { ChevronLeft: 'ChevronLeft', ChevronRight: 'ChevronRight', History: 'History', RefreshCw: 'RefreshCw' },
    './portal-helpers': { ...helpers, portalRequest: async (url, body) => { assert.equal(body, undefined, 'History never writes'); reads.push(url); return response } },
  })
  const render = () => hooks.render(() => module.KnowledgeHistory({ articleId }))
  return { event, reads, swrKeys, module, render, setState(value) { state = { ...state, ...value } }, setResponse(value) { response = value }, setArticle(id) { articleId = id; state = { ...state, data: { ...state.data, articleId: id, events: [] } } }, flush() { hooks.effects(); render() }, click(label) { const button = nodes(render(), 'button').find(node => node.props['aria-label'] === label || text(node).trim() === label); assert.ok(button, label); button.props.onClick(); hooks.effects() } }
}

test('history transport verifies the exact article, page, saved version and full document before display', async () => {
  const ui = historyFixture(), url = `/api/admin/knowledge?view=history&page=1&id=${ui.event.articleId}`
  const valid = await ui.module.readKnowledgeHistory(url); assert.equal(valid.events[0].document.draft.content, ui.event.document.draft.content)
  for (const altered of [{ ...valid, articleId: randomUUID() }, { ...valid, page: 2 }, { ...valid, events: [{ ...ui.event, nextVersion: 'b'.repeat(64) }] }, { ...valid, events: [{ ...ui.event, articleId: randomUUID() }] }]) {
    ui.setResponse(altered); await assert.rejects(ui.module.readKnowledgeHistory(url), /exact saved revision history could not be verified/)
  }
})

test('every history column opens the complete saved revision, with no mutation controls or automatic restoration', () => {
  const ui = historyFixture(), cells = nodes(nodes(ui.render(), 'tbody')[0], 'td')
  assert.equal(cells.length, 7)
  for (const cell of cells) {
    const button = nodes(cell, 'button')[0]; assert.equal(button.props.type, 'button'); button.props.onClick()
    const article = nodes(ui.render(), 'article').find(node => node.props['aria-label'] === 'Exact historical content')
    assert.ok(article); assert.equal(nodes(article, 'pre')[0].props.children, ui.event.document.draft.content)
    assert.match(text(article), /Read-only saved revision/)
    assert.equal(nodes(article, 'input').length, 0); assert.equal(nodes(article, 'textarea').length, 0)
    assert.equal(nodes(article, 'Link')[0].props.href, `/admin/knowledge?edit=${ui.event.articleId}`)
    ui.click('Close revision')
  }
  assert.equal(ui.reads.length, 0)
  ui.click('Next'); ui.render(); assert.match(ui.swrKeys.at(-1).url, /page=2/)
  assert.equal(nodes(ui.render(), 'article').length, 0); assert.equal(ui.swrKeys.at(-1).options.keepPreviousData, false)
})

test('history selection cannot retain private text after authorization is revoked or switch to another article scope', () => {
  const ui = historyFixture(), label = `Open saved article for ${ui.event.document.draft.title}`
  ui.click(label); assert.equal(nodes(ui.render(), 'article').length, 1)
  ui.setState({ error: new helpers.PortalRequestError('Access revoked', 403) }); ui.render(); ui.flush()
  assert.equal(nodes(ui.render(), 'article').length, 0, 'Revoked access must hide a previously selected full revision')
  ui.setState({ error: null }); ui.click(label)
  ui.setArticle(randomUUID()); ui.render(); ui.flush()
  assert.equal(nodes(ui.render(), 'article').length, 0, 'Article-scope changes must not retain another article revision')
})
