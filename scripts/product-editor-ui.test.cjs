const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ').replace(/\s+/g, ' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? text(tree.props?.children) : String(tree)
}
function compile(path, modules, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '..', path), 'utf8'), { fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = compile('lib/product-editor-policy.ts', { zod: require('zod') })
const target = { kind: 'catalog', brand: 'honda', slug: 'test-engine' }
const values = { title: 'Honda test engine', description: 'Product description', price: 1000, images: ['https://images.example.test/engine.jpg'], category: 'engine', model: 'Accord', year: '2015', availability: 'in_stock', quantity: 2, condition: 'used', brand: 'honda', excludeFromFeed: false }
function makeDocument(overrides = {}) { return { target, version: 'a'.repeat(64), values, draft: null, publication: { published: true, publicPath: '/brands/honda/test-engine', source: 'Uploaded catalog product' }, brandOptions: [{ slug: 'honda', label: 'Honda' }], image: { src: values.images[0], generatedSrc: '/api/product-image/honda/test-engine?v=2', fallbackSrc: '/images/parts/engine-used.jpg', illustrative: false }, warnings: [], ...overrides } }
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
function fixture(handler, initial = makeDocument()) {
  const slots = [], effects = [], requests = []
  let cursor = 0, uuid = 0, current = initial
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn) } },
  }
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request)
    const custom = handler?.(request, next => { current = next }, current)
    return custom !== undefined ? custom : response({ document: current })
  }
  const module = compile('components/admin/product-detail-editor.tsx', {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'next/image': { __esModule: true, default: 'Image' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': Object.fromEntries(['ArrowLeft', 'ArrowUpRight', 'ChevronLeft', 'ChevronRight', 'Eye', 'ImageIcon', 'Plus', 'RefreshCw', 'Save', 'Send', 'Trash2'].map(name => [name, name])),
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription'].map(name => [name, name])),
    '@/lib/product-editor-policy': policy,
  }, { fetch, crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` } })
  const render = () => { cursor = 0; return module.ProductDetailEditor({ target: initial.target }) }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    render, requests, flush,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    change(name, value) { const node = ['input', 'select', 'textarea'].flatMap(type => nodes(render(), type)).find(node => node.props.name === name); assert.ok(node, `field ${name}`); node.props.onChange({ target: { value } }) },
    async submit(intent = 'save_draft') { nodes(render(), 'form')[0].props.onSubmit({ preventDefault() {}, nativeEvent: { submitter: { value: intent } } }); await flush() },
    async click(label) { const element = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(element, `button ${label}`); element.props.onClick(); await flush() },
    confirm() { const checkbox = nodes(render(), 'input').find(node => node.props.type === 'checkbox' && !node.props.name); assert.ok(checkbox); checkbox.props.onChange({ target: { checked: true } }) },
  }
}
function saveResponse(request, update, current) {
  if (request.method !== 'POST') return
  const document = { ...current, version: 'b'.repeat(64), draft: request.payload.intent === 'save_draft' ? request.payload.values : null,
    values: request.payload.intent === 'publish' ? request.payload.values : current.values,
    publication: { ...current.publication, published: request.payload.intent !== 'unpublish' && current.publication.published || request.payload.intent === 'publish' },
  }
  update(document)
  return response({ document, message: request.payload.intent === 'save_draft' ? 'Private draft saved; storefront unchanged.' : request.payload.intent === 'publish' ? 'Reviewed product published.' : 'Product unpublished.' })
}

test('draft save uses the exact product/version and does not publish edited content', async () => {
  const ui = fixture(saveResponse); await ui.load(); ui.change('title', 'Edited product title'); await ui.submit()
  const post = ui.requests.find(row => row.method === 'POST')
  assert.deepEqual(post.payload.target, target); assert.equal(post.payload.expectedVersion, 'a'.repeat(64)); assert.equal(post.payload.intent, 'save_draft'); assert.equal(post.payload.values.title, 'Edited product title')
  assert.match(text(ui.render()), /Private draft saved; storefront unchanged/)
  assert.match(text(ui.render()), /Saved private draft available/)
  assert.equal(ui.requests.filter(row => row.payload?.intent === 'publish').length, 0)
})

test('publication requires explicit review and sends the frozen reviewed fields, not later local changes', async () => {
  const ui = fixture(saveResponse); await ui.load(); ui.change('title', 'Reviewed title'); await ui.submit('publish')
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  await ui.click('Publish this exact product'); assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.change('title', 'A later unreviewed title'); ui.confirm(); await ui.click('Publish this exact product')
  const post = ui.requests.find(row => row.method === 'POST')
  assert.equal(post.payload.intent, 'publish'); assert.equal(post.payload.values.title, 'Reviewed title')
  assert.equal(post.payload.expectedVersion, 'a'.repeat(64))
  assert.match(text(ui.render()), /Reviewed product published/)
})

test('unpublish review affects only the exact target and sends no replacement product fields', async () => {
  const ui = fixture(saveResponse); await ui.load(); await ui.click('Unpublish product')
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.confirm(); await ui.click('Confirm unpublish this product')
  const post = ui.requests.find(row => row.method === 'POST')
  assert.equal(post.payload.intent, 'unpublish'); assert.deepEqual(post.payload.target, target); assert.equal('values' in post.payload, false)
  assert.match(text(ui.render()), /Not published on website/)
})

test('an uncertain save retains the identical request ID, values and version for retry', async () => {
  let writes = 0
  const ui = fixture((request, update, current) => { if (request.method !== 'POST') return; if (++writes === 1) throw new TypeError('response lost'); return saveResponse(request, update, current) })
  await ui.load(); ui.change('price', '1250.50'); await ui.submit()
  assert.match(text(ui.render()), /server may have saved the action/)
  await ui.click('Retry the same draft save request')
  const posts = ui.requests.filter(row => row.method === 'POST')
  assert.equal(posts.length, 2); assert.equal(posts[0].body, posts[1].body)
  ui.change('price', '1260'); await ui.submit()
  assert.notEqual(ui.requests.filter(row => row.method === 'POST')[2].payload.requestId, posts[1].payload.requestId)
})

test('stale versions require a saved-record reload rather than overwriting another editor', async () => {
  let writes = 0
  const ui = fixture((request, update, current) => { if (request.method !== 'POST') return; if (++writes === 1) { update({ ...current, version: 'c'.repeat(64), values: { ...values, title: 'Concurrent editor title' } }); return response({ error: 'Product changed; reload current version.' }, 409) } return saveResponse(request, update, current) })
  await ui.load(); ui.change('title', 'My title'); await ui.submit(); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 1)
  assert.match(text(ui.render()), /source or draft changed/)
  await ui.click('Reload and review saved product')
  ui.change('title', 'Reviewed updated title'); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST')[1].payload.expectedVersion, 'c'.repeat(64))
})

test('legacy values can be opened for correction, while invalid mutations stay blocked', async () => {
  const ui = fixture(saveResponse, makeDocument({ values: { ...values, title: 'A' } })); await ui.load()
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'title').props.value, 'A')
  await ui.submit(); assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.change('title', 'Fixed title'); ui.change('quantity', '0'); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  assert.match(text(ui.render()), /zero quantity cannot be marked in stock/)
})

test('unlinked inventory needs explicit brand, price and quantity before a publish review', async () => {
  const listing = makeDocument({ target: { kind: 'listing', id: 'listing-one' }, values: { ...values, brand: '', price: null, quantity: null }, publication: { published: false, publicPath: null, source: 'Inventory listing' } })
  const ui = fixture(saveResponse, listing); await ui.load(); await ui.submit('publish')
  assert.match(text(ui.render()), /Choose a supported brand/)
  ui.change('brand', 'honda'); await ui.submit('publish')
  assert.match(text(ui.render()), /need a positive price and a quantity/)
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  await ui.submit('save_draft')
  assert.equal(ui.requests.find(row => row.method === 'POST').payload.intent, 'save_draft')
})

test('product pages verify administrator identity before rendering an exact editor target', async () => {
  for (const [path, params] of [['app/admin/products/[brand]/[slug]/page.tsx', { brand: 'honda', slug: 'test-engine' }], ['app/admin/products/listing/[id]/page.tsx', { id: 'listing-one' }]]) {
    const page = compile(path, { '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/product-editor-policy': policy, '@/components/admin/product-detail-editor': { ProductDetailEditor: 'Editor' }, '@/components/admin/assistant-panel': { AssistantPanel: 'Assistant' }, 'next/navigation': { redirect() { throw new Error('login redirect') }, notFound() { throw new Error('not found') } }, 'react/jsx-runtime': { jsx, jsxs: jsx } })
    await assert.rejects(page.default({ params: Promise.resolve(params) }), /login redirect/)
  }
})
