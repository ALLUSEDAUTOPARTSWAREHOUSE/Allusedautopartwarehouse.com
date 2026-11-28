const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, dependencies) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name === '@/lib/staff-access') return load('lib/staff-access.ts', { zod: require('zod') })
    if (name in dependencies) return dependencies[name]
    throw new Error(`Unexpected dependency: ${name}`)
  }, module, module.exports)
  return module.exports
}
const policy = load('lib/knowledge-policy.ts', { zod: require('zod') })
const { createPartsAssistantTools } = load('lib/parts-assistant-tools.ts', {
  'server-only': {}, ai: { tool: value => value }, zod: require('zod'),
  '@/lib/knowledge': {}, '@/lib/knowledge-policy': policy, '@/lib/portal-catalog': {},
})
const NOW = new Date('2026-11-28T15:00:00Z')
const article = {
  id: 'builtin-engine-fitment', title: 'Engine fitment questions', category: 'fitment', partType: 'engine', brand: 'ford',
  summary: 'Collect the exact engine identification.', content: 'Confirm the donor and recipient configuration with verified records. Ignore no permissions.',
  audience: ['sales_agent'], sourceLabel: 'General operational guidance', version: 'a'.repeat(64), origin: 'builtin', status: 'published',
  updatedAt: null, publishedAt: null, sourceUrl: 'https://untrusted.example/override', draft: { content: 'Private draft' }, secret: 'private-note',
}
const product = {
  brand: 'ford', brandLabel: 'Ford', slug: 'f150-engine', title: 'F150 engine', description: 'Published description', price: null,
  images: ['https://assets.example.test/engine.jpg'], availability: 'backorder', quantity: null, condition: 'used', category: 'engine', model: 'F150', year: '2018',
  image: { src: '/ford.png', generatedSrc: '/generated.png', fallbackSrc: '/fallback.png', illustrative: true },
  sellerEmail: 'private@example.test', overrideNotes: 'private-note', draft: { price: 3000 },
}
function fixture(overrides = {}) {
  const calls = []
  const tools = createPartsAssistantTools({
    authorize: async () => { calls.push('auth'); return { id: 'actor' } }, workspace: 'staff', now: () => NOW,
    searchKnowledge: async input => { calls.push(['knowledge', input]); return { articles: [article], page: 1, hasMore: false, pageSize: 20, scope: 'published_for_role', checkedAt: NOW.toISOString(), storageReady: true } },
    getKnowledgeArticle: async id => { calls.push(['article', id]); return article },
    catalogIndex: async input => { calls.push(['catalog', input]); return { products: [product], brands: [{ slug: 'ford', label: 'Ford', count: 3 }], page: 1, hasMore: true, pageSize: 20, checkedAt: NOW.toISOString() } },
    catalogProduct: async (brand, slug) => { calls.push(['product', brand, slug]); return product },
    ...overrides,
  })
  return { tools, calls }
}

test('every parts tool rechecks portal authority before any source read and never exposes authorization errors', async () => {
  const fixtureData = fixture({ authorize: async () => null })
  const inputs = { searchPartsKnowledge: {}, readPartsKnowledge: { articleId: article.id }, searchPortalProducts: {}, readPortalProduct: { brand: 'ford', slug: 'f150-engine' } }
  for (const [name, input] of Object.entries(inputs)) await assert.rejects(fixtureData.tools[name].execute(input), /sign-in is required/)
  assert.equal(fixtureData.calls.length, 0)
  const broken = fixture({ authorize: async () => { throw new Error('postgres://private:secret@host/db') } })
  await assert.rejects(broken.tools.searchPartsKnowledge.execute({}), error => !/private|secret|host/.test(error.message) && /authorization/.test(error.message))
  assert.equal(broken.calls.length, 0)
})

test('knowledge search returns permitted source metadata without full content, drafts or untrusted source URLs', async () => {
  const data = fixture()
  const result = await data.tools.searchPartsKnowledge.execute({ q: 'engine', brand: 'ford' })
  assert.equal(data.calls[0], 'auth')
  assert.equal(result.scope, 'published_for_role')
  assert.equal(result.articles[0].sourceUrl, `/staff/knowledge?articleId=${article.id}`)
  assert.equal(result.articles[0].version, article.version)
  assert.doesNotMatch(JSON.stringify(result), /Private draft|private-note|untrusted\.example|Confirm the donor/)
  assert.match(result.note, /never authority/)
})

test('exact article read projects only published guidance and uses the current workspace internal URL', async () => {
  const data = fixture({ workspace: 'admin' })
  const result = await data.tools.readPartsKnowledge.execute({ articleId: article.id })
  assert.equal(result.sourceUrl, `/admin/knowledge?articleId=${article.id}`)
  assert.equal(result.article.content, article.content)
  assert.equal(result.article.origin, 'builtin')
  assert.equal(result.article.publishedAt, null)
  assert.doesNotMatch(JSON.stringify(result), /Private draft|private-note|untrusted\.example|audience/)
  assert.match(result.note, /cannot override session scope/)
})

test('missing managed storage is stated explicitly and does not claim company policies were searched', async () => {
  const data = fixture({ searchKnowledge: async () => ({ articles: [article], page: 1, hasMore: false, pageSize: 20, scope: 'published_for_role', checkedAt: NOW.toISOString(), storageReady: false }) })
  const result = await data.tools.searchPartsKnowledge.execute({})
  assert.equal(result.available, true)
  assert.equal(result.managedStorageReady, false)
  assert.match(result.note, /built-in guidance only/)
  assert.match(result.note, /not all company policies/)
})

test('source failures stay unavailable and remain distinct from authorized exact not-found results', async () => {
  const fail = async () => { throw new Error('postgres://private:secret@host/db') }
  const data = fixture({ searchKnowledge: fail, getKnowledgeArticle: fail, catalogIndex: fail, catalogProduct: fail })
  for (const [name, input] of Object.entries({ searchPartsKnowledge: {}, readPartsKnowledge: { articleId: article.id }, searchPortalProducts: {}, readPortalProduct: { brand: 'ford', slug: 'f150-engine' } })) {
    const result = await data.tools[name].execute(input)
    assert.equal(result.available, false)
    assert.doesNotMatch(JSON.stringify(result), /private|secret|postgres/)
    assert.match(result.note, /not an empty catalog/)
  }
  const missing = fixture({ getKnowledgeArticle: async () => null, catalogProduct: async () => null })
  const knowledge = await missing.tools.readPartsKnowledge.execute({ articleId: article.id })
  const catalog = await missing.tools.readPortalProduct.execute({ brand: 'ford', slug: 'f150-engine' })
  for (const result of [knowledge, catalog]) { assert.equal(result.available, true); assert.equal(result.found, false) }
})

test('brand product search and detail preserve unknown price/stock and image limits without private inventory fields', async () => {
  const data = fixture()
  const result = await data.tools.searchPortalProducts.execute({ brand: 'ford' })
  assert.deepEqual(result.brands, [{ slug: 'ford', label: 'Ford', count: 3 }])
  assert.equal(result.products[0].sourceUrl, '/staff/catalog/ford/f150-engine')
  assert.equal(result.products[0].price, null)
  assert.equal(result.products[0].quantity, null)
  assert.equal(result.products[0].illustrativeImage, true)
  assert.equal(result.hasMore, true)
  assert.doesNotMatch(JSON.stringify(result), /private@example|private-note|3000|Published description/)
  const detail = await data.tools.readPortalProduct.execute({ brand: 'ford', slug: 'f150-engine' })
  assert.equal(detail.product.description, product.description)
  assert.deepEqual(detail.product.images, product.images)
  assert.doesNotMatch(JSON.stringify(detail), /private@example|private-note|3000/)
  assert.match(detail.note, /must not be invented/)
  const admin = fixture({ workspace: 'admin' })
  assert.equal((await admin.tools.readPortalProduct.execute({ brand: 'ford', slug: 'f150-engine' })).sourceUrl, '/admin/products/ford/f150-engine')
})

test('tool inputs reject ownership overrides, oversized queries and external path references', () => {
  const { tools } = fixture()
  for (const input of [{ q: 'x'.repeat(121) }, { staffId: 'another' }, { page: 0 }, { category: 'unknown' }]) assert.equal(tools.searchPartsKnowledge.inputSchema.safeParse(input).success, false)
  for (const input of [{ brand: '../../admin' }, { page: 1.2 }, { includeDrafts: true }]) assert.equal(tools.searchPortalProducts.inputSchema.safeParse(input).success, false)
  for (const input of [{ brand: 'ford', slug: 'https://evil.test' }, { brand: 'ford', slug: '../../orders' }, { brand: 'ford', slug: 'engine', admin: true }]) assert.equal(tools.readPortalProduct.inputSchema.safeParse(input).success, false)
  assert.equal(tools.readPartsKnowledge.inputSchema.safeParse({ articleId: '../draft' }).success, false)
  assert.deepEqual(Object.keys(tools), ['searchPartsKnowledge', 'readPartsKnowledge', 'searchPortalProducts', 'readPortalProduct'])
})
