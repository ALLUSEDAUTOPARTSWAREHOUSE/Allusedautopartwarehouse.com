const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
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
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => { if (name === '@/lib/staff-access') return compile('lib/staff-access.ts', { zod: require('zod') }); if (!(name in modules)) throw Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = compile('lib/knowledge-policy.ts', { zod: require('zod') })
const productPolicy = compile('lib/product-editor-policy.ts', { zod: require('zod') })
const id = '11111111-1111-4111-8111-111111111111'
const checkedAt = '2026-11-28T12:00:00Z'
const brands = [{ slug: 'honda', label: 'Honda' }]
const values = { title: 'Engine fitment checks', category: 'engines', partType: 'engine', brand: 'honda', summary: 'Confirm the exact engine code.', content: 'Request the exact vehicle and engine code. Retain documented fitment evidence.', audience: ['sales_agent', 'support_team'], sourceLabel: 'Reviewed internal fitment checklist v1' }
const article = { ...values, id: 'builtin-engine-fitment', origin: 'builtin', version: 'a'.repeat(64), status: 'published', updatedAt: null, publishedAt: null, sourceUrl: '/staff/knowledge?articleId=builtin-engine-fitment' }
const initialDocument = { id, origin: 'managed', version: 'a'.repeat(64), values, draft: null, status: 'published', updatedAt: checkedAt, publishedAt: checkedAt }
const product = { brand: 'honda', brandLabel: 'Honda', slug: 'accord-engine-2015', title: 'Honda Accord engine', description: 'Recorded product description.', price: null, images: [], availability: 'in_stock', quantity: null, condition: 'used', category: 'engine', model: 'Accord', year: '2015', image: { src: '/api/product-image/honda/accord-engine-2015?v=2', generatedSrc: '/api/product-image/honda/accord-engine-2015?v=2', fallbackSrc: '/images/parts/engine-used.jpg', illustrative: true } }
const response = (value, status = 200) => ({ ok: status < 400, status, json: async () => value })
const flush = () => new Promise(resolve => setImmediate(resolve))

function fixture({ component = 'KnowledgeEditor', props = {}, handler, ready = true } = {}) {
  const slots = [], effects = [], requests = [], cache = new Map()
  let cursor = 0, uuid = 0, revision = 0, document = { ...initialDocument }
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn) } },
  }
  const swr = (key, fetcher) => {
    if (!cache.has(key)) {
      const state = { data: undefined, error: undefined, isLoading: true, isValidating: false }
      state.mutate = async () => {
        state.isValidating = true
        try { state.data = await fetcher(key); state.error = undefined; return state.data }
        catch (failure) { state.error = failure; throw failure }
        finally { state.isLoading = false; state.isValidating = false }
      }
      cache.set(key, state); void state.mutate().catch(() => undefined)
    }
    return cache.get(key)
  }
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request)
    const custom = handler?.(request, next => { document = next }, document)
    if (custom !== undefined) return custom
    const query = new URL(url, 'https://example.test').searchParams, page = Number(query.get('page') || 1)
    if (request.method === 'POST') {
      const payload = request.payload
      document = { ...document, version: (++revision).toString(16).padStart(64, 'b'), updatedAt: checkedAt,
        values: payload.intent === 'publish' || payload.intent === 'create_draft' ? payload.values : document.values,
        draft: payload.intent.includes('draft') ? payload.values : null,
        status: payload.intent === 'publish' ? 'published' : payload.intent === 'unpublish' ? 'unpublished' : payload.intent === 'create_draft' ? 'draft' : document.status,
      }
      return response({ document, message: payload.intent === 'publish' ? 'Published for the selected departments.' : payload.intent === 'unpublish' ? 'Unpublished from staff guidance.' : 'Private draft saved. Published guidance is unchanged.' })
    }
    if (url.startsWith('/api/admin/knowledge')) {
      if (query.has('id')) return response({ document })
      return response({ articles: ready ? [{ id: document.id, version: document.version, status: document.status, hasDraft: Boolean(document.draft), ...values, updatedAt: checkedAt, publishedAt: checkedAt }] : [], page, hasMore: false, pageSize: 20, checkedAt, storageReady: ready })
    }
    if (url.startsWith('/api/knowledge')) {
      if (query.has('id')) return response({ article })
      return response({ articles: [article], page, hasMore: false, pageSize: 20, checkedAt, storageReady: ready, scope: 'published_for_role' })
    }
    if (query.has('slug')) return response({ product })
    return response({ products: [product], brands: [{ ...brands[0], count: 1 }], page, hasMore: true, pageSize: 20, checkedAt })
  }
  const helpers = compile('components/knowledge/portal-helpers.ts', { '@/lib/knowledge-policy': policy, '@/lib/product-editor-policy': productPolicy }, { fetch })
  const path = ['KnowledgeEditor', 'KnowledgeManager'].includes(component) ? 'knowledge-manager' : ['PortalCatalog', 'PortalProductDetail', 'CatalogPhoto'].includes(component) ? 'portal-catalog' : 'knowledge-library'
  const module = compile(`components/knowledge/${path}.tsx`, {
    react, swr: { __esModule: true, default: swr }, 'next/link': { __esModule: true, default: 'Link' }, 'next/image': { __esModule: true, default: 'Image' },
    '@/lib/knowledge-policy': policy, './portal-helpers': helpers, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogHeader', 'DialogTitle'].map(name => [name, name])),
    'lucide-react': Object.fromEntries(['ArrowLeft', 'BookOpen', 'Car', 'ChevronLeft', 'ChevronRight', 'FileText', 'ImageIcon', 'PencilLine', 'Plus', 'RefreshCw', 'Save', 'Search', 'Send'].map(name => [name, name])),
  }, { crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` } })
  const parameters = { brands, articleId: id, copyId: null, mode: 'staff', id: article.id, brand: product.brand, slug: product.slug, ...props }
  const render = () => { cursor = 0; const result = module[component](parameters); return component === 'KnowledgeManager' ? result.type(result.props) : result }
  const settle = async () => { for (let i = 0; i < 4; i++) { render(); for (const effect of effects.splice(0)) effect(); await flush() } }
  return {
    render, requests, helpers, settle,
    async load() { await settle() },
    change(name, value) { const element = ['input', 'select', 'textarea'].flatMap(type => nodes(render(), type)).find(node => node.props.name === name); assert.ok(element, `field ${name}`); element.props.onChange({ target: typeof value === 'boolean' ? { checked: value } : { value } }) },
    async click(label, { permitDisabled = false } = {}) { const element = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(element, `button ${label}`); if (!permitDisabled) assert.equal(Boolean(element.props.disabled), false, `${label} enabled`); element.props.onClick(); await settle() },
    async submit(label = 'Save knowledge draft') { const form = nodes(render(), 'form').find(node => node.props['aria-label'] === label); assert.ok(form, `form ${label}`); form.props.onSubmit({ preventDefault() {} }); await settle() },
    confirm() { const checkbox = nodes(render(), 'input').find(node => node.props.type === 'checkbox' && !node.props.name); assert.ok(checkbox); checkbox.props.onChange({ target: { checked: true } }) },
  }
}

test('published library searches the real filters and keeps article links inside the staff portal', async () => {
  const ui = fixture({ component: 'KnowledgeLibrary', props: { articleId: null } }); await ui.load()
  ui.change('q', 'transmission response'); ui.change('brand', 'honda'); ui.change('partType', 'transmission'); ui.change('category', 'sales_objections'); await ui.submit('Search parts knowledge')
  const query = new URL(ui.requests.at(-1).url, 'https://example.test').searchParams
  assert.equal(query.get('q'), 'transmission response'); assert.equal(query.get('brand'), 'honda'); assert.equal(query.get('partType'), 'transmission'); assert.equal(query.get('category'), 'sales_objections')
  assert.ok(nodes(ui.render(), 'Link').every(link => link.props.href === `/staff/knowledge?articleId=${article.id}` && !link.props.target))
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
})

test('staff article details show exact source content without exposing administrator editing controls', async () => {
  const ui = fixture({ component: 'KnowledgeArticleView' }); await ui.load()
  assert.equal(ui.requests[0].url, `/api/knowledge?id=${article.id}`)
  assert.match(text(ui.render()), /Reviewed internal fitment checklist v1/)
  assert.match(text(ui.render()), /Retain documented fitment evidence/)
  assert.equal(nodes(ui.render(), 'Link').some(link => link.props.href.startsWith('/admin/')), false)
  const admin = fixture({ component: 'KnowledgeArticleView', props: { mode: 'admin' } }); await admin.load()
  assert.ok(nodes(admin.render(), 'Link').some(link => link.props.href === `/admin/knowledge?copy=${article.id}`))
})

test('missing knowledge storage stays distinct from empty results and blocks draft creation', async () => {
  const library = fixture({ component: 'KnowledgeLibrary', props: { articleId: null }, ready: false }); await library.load()
  assert.match(text(library.render()), /Managed knowledge storage is not ready/)
  assert.match(text(library.render()), /Engine fitment checks/)
  const index = fixture({ component: 'KnowledgeManager', props: { articleId: null }, ready: false }); await index.load()
  assert.match(text(index.render()), /not a confirmed empty library/)
  assert.ok(nodes(index.render(), 'button').find(node => text(node).trim() === 'Create article').props.disabled)
  const editor = fixture({ props: { articleId: null }, ready: false }); await editor.load(); await editor.submit()
  assert.equal(editor.requests.filter(row => row.method === 'POST').length, 0)
  assert.ok(nodes(editor.render(), 'fieldset')[0].props.disabled)
})

test('copying built-in guidance waits for explicit save and subsequent saves update the acknowledged article ID', async () => {
  const ui = fixture({ props: { articleId: null, copyId: article.id } }); await ui.load()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  assert.equal(nodes(ui.render(), 'input').find(node => node.props.name === 'title').props.value, values.title)
  ui.change('title', 'Reviewed engine fitment checklist'); await ui.submit()
  const first = ui.requests.find(row => row.method === 'POST').payload
  assert.equal(first.intent, 'create_draft'); assert.equal('articleId' in first, false); assert.equal('expectedVersion' in first, false)
  assert.equal(first.values.sourceLabel, values.sourceLabel)
  assert.match(text(ui.render()), /Private draft saved. Published guidance is unchanged/)
  ui.change('summary', 'An updated private summary'); await ui.submit()
  const second = ui.requests.filter(row => row.method === 'POST')[1].payload
  assert.equal(second.intent, 'save_draft'); assert.equal(second.articleId, id); assert.equal(second.expectedVersion, 'b'.repeat(63) + '1')
})

test('publication freezes reviewed content, scope and version and requires the explicit confirmation checkbox', async () => {
  const ui = fixture(); await ui.load(); ui.change('content', 'A reviewed customer response.'); ui.change('audience-support_team', false)
  await ui.click('Review publication'); assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  await ui.click('Publish this exact article', { permitDisabled: true }); assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.change('content', 'A later unreviewed change'); ui.change('audience-support_team', true)
  ui.confirm(); await ui.click('Publish this exact article')
  const sent = ui.requests.find(row => row.method === 'POST').payload
  assert.equal(sent.intent, 'publish'); assert.equal(sent.articleId, id); assert.equal(sent.expectedVersion, 'a'.repeat(64))
  assert.equal(sent.values.content, 'A reviewed customer response.'); assert.deepEqual(sent.values.audience, ['sales_agent'])
})

test('uncertain draft creation blocks fresh writes and retries the exact UUID and content', async () => {
  let writes = 0
  const ui = fixture({ props: { articleId: null, copyId: article.id }, handler: request => { if (request.method === 'POST' && ++writes === 1) throw Error('ack lost') } })
  await ui.load(); await ui.submit(); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 1)
  assert.match(text(ui.render()), /save result is unconfirmed/)
  assert.ok(nodes(ui.render(), 'button').find(node => text(node).trim() === 'Reload saved article').props.disabled)
  await ui.click('Retry same knowledge request')
  const writesSent = ui.requests.filter(row => row.method === 'POST')
  assert.equal(writesSent[0].body, writesSent[1].body)
  assert.match(text(ui.render()), /Private draft saved/)
})

test('stale article versions require a fresh read before a new draft save', async () => {
  let writes = 0
  const ui = fixture({ handler: (request, update, current) => {
    if (request.method === 'POST' && ++writes === 1) { update({ ...current, version: 'c'.repeat(64), values: { ...values, title: 'Concurrent title' } }); return response({ error: 'This article changed after you opened it.' }, 409) }
  } })
  await ui.load(); ui.change('title', 'My local title'); await ui.submit(); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 1)
  await ui.click('Reload & review current article'); ui.change('title', 'Reviewed newer title'); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST')[1].payload.expectedVersion, 'c'.repeat(64))
})

test('unpublication targets one exact saved article and never sends replacement draft values', async () => {
  const ui = fixture(); await ui.load(); await ui.click('Unpublish article')
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.confirm(); await ui.click('Confirm unpublish article')
  const body = ui.requests.find(row => row.method === 'POST').payload
  assert.equal(body.intent, 'unpublish'); assert.equal(body.articleId, id); assert.equal('values' in body, false)
  assert.match(text(ui.render()), /Unpublished from staff guidance/)
})

test('article draft validation requires a real source label and at least one department audience', async () => {
  const ui = fixture(); await ui.load(); ui.change('sourceLabel', ''); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  ui.change('sourceLabel', values.sourceLabel); ui.change('audience-sales_agent', false); ui.change('audience-support_team', false); await ui.submit()
  assert.equal(ui.requests.filter(row => row.method === 'POST').length, 0)
  assert.match(text(ui.render()), /audience/)
})

test('brand catalog shows real columns and exact product/pagination links within the staff portal', async () => {
  const ui = fixture({ component: 'PortalCatalog', props: { q: 'engine', page: 1 } }); await ui.load()
  const query = new URL(ui.requests[0].url, 'https://example.test').searchParams
  assert.equal(query.get('brand'), 'honda'); assert.equal(query.get('q'), 'engine')
  assert.match(text(ui.render()), /Recorded price \(USD\)/); assert.match(text(ui.render()), /Quote required/); assert.match(text(ui.render()), /Unspecified/)
  const links = nodes(ui.render(), 'Link')
  assert.ok(links.some(link => link.props.href === '/staff/catalog/honda/accord-engine-2015'))
  assert.ok(links.some(link => link.props.href === '/staff/catalog?page=2&brand=honda&q=engine'))
  assert.ok(links.every(link => link.props.href.startsWith('/staff/catalog') && !link.props.target))
})

test('product details reject mismatched records and distinguish unspecified stock from zero', async () => {
  const invalid = fixture({ component: 'PortalProductDetail', handler: () => response({ product: { ...product, slug: 'different-engine' } }) }); await invalid.load()
  assert.match(text(invalid.render()), /exact published product could not be verified/)
  assert.doesNotMatch(text(invalid.render()), /Recorded product description/)
  const valid = fixture({ component: 'PortalProductDetail' }); await valid.load()
  assert.match(text(valid.render()), /Quote required/); assert.match(text(valid.render()), /Unspecified/)
  assert.match(text(valid.render()), /Recorded product description/)
  assert.ok(nodes(valid.render(), 'Link').every(link => link.props.href.startsWith('/staff/') && !link.props.target))
  assert.equal(valid.requests.filter(row => row.method === 'POST').length, 0)
})

test('failed catalog reads cannot claim that inventory is empty or out of stock', async () => {
  const ui = fixture({ component: 'PortalCatalog', handler: () => response({ error: 'Published catalog unavailable' }, 503) }); await ui.load()
  assert.match(text(ui.render()), /Published catalog unavailable/)
  assert.doesNotMatch(text(ui.render()), /No published products|0 published parts|Out of stock/)
})

test('staff and admin pages authenticate before parsing exact records and embed the correct assistant scope', async () => {
  let staff = null, admin = null
  const dependencies = {
    'next/link': { __esModule: true, default: 'Link' }, 'next/navigation': { redirect(url) { throw Error(`redirect:${url}`) }, notFound() { throw Error('not-found') } },
    '@/lib/staff-auth': { getStaffSession: async () => staff }, '@/lib/admin-auth': { getAdminSession: async () => admin }, '@/lib/brand-catalog': { BRAND_DIRECTORY: brands },
    '@/components/knowledge/knowledge-library': { KnowledgeLibrary: 'Library' }, '@/components/knowledge/knowledge-manager': { KnowledgeManager: 'Manager' }, '@/components/knowledge/portal-catalog': { PortalCatalog: 'Catalog', PortalProductDetail: 'Product' },
    '@/lib/knowledge-policy': policy, '@/components/knowledge/knowledge-history': { KnowledgeHistory: 'History' }, '@/components/knowledge/knowledge-upload': { KnowledgeUploadPanel: 'Upload' },
    '@/components/admin/assistant-panel': { AssistantPanel: 'Assistant' }, 'lucide-react': { BookOpen: 'BookOpen', Car: 'Car', PencilLine: 'PencilLine' }, 'react/jsx-runtime': { jsx, jsxs: jsx },
  }
  const knowledge = compile('app/staff/knowledge/page.tsx', dependencies)
  const catalog = compile('app/staff/catalog/page.tsx', dependencies)
  const detail = compile('app/staff/catalog/[brand]/[slug]/page.tsx', dependencies)
  const adminPage = compile('app/admin/knowledge/page.tsx', dependencies)
  for (const page of [knowledge, catalog]) await assert.rejects(page.default({ searchParams: Promise.resolve({ articleId: ['bad'] }) }), /redirect:\/staff\/login/)
  await assert.rejects(detail.default({ params: Promise.resolve({ brand: '..', slug: 'bad' }) }), /redirect:\/staff\/login/)
  await assert.rejects(adminPage.default({ searchParams: Promise.resolve({ edit: 'bad' }) }), /redirect:\/admin\/login/)
  staff = { id: 'staff-one', role: 'support_team', accessLevel: 'limited' }
  const tree = await detail.default({ params: Promise.resolve({ brand: product.brand, slug: product.slug }) })
  assert.deepEqual(nodes(tree, 'Product')[0].props, { brand: product.brand, slug: product.slug })
  assert.equal(nodes(tree, 'Assistant')[0].props.staffRole, 'support_team')
  assert.match(nodes(tree, 'Assistant')[0].props.contextPrompt, /accord-engine-2015/)
  staff.accessLevel = 'all'
  await assert.rejects(detail.default({ params: Promise.resolve({ brand: product.brand, slug: product.slug }) }), /redirect:\/admin\/products\/honda\/accord-engine-2015/)
  await assert.rejects(knowledge.default({ searchParams: Promise.resolve({ articleId: article.id }) }), /redirect:\/admin\/knowledge\?articleId=builtin-engine-fitment/)
  admin = { email: 'owner@example.test' }
  await assert.rejects(adminPage.default({ searchParams: Promise.resolve({ edit: id, articleId: article.id }) }), /not-found/)
})
