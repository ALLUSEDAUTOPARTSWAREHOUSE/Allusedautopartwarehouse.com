const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name === 'server-only') return {}
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    throw new Error('Unexpected dependency: ' + name)
  }, module, module.exports)
  return module.exports
}
const visibility = load('lib/catalog-reset-policy.ts')
const policy = { SHIPPING: { label: 'Published shipping policy' }, USED_WARRANTY: 'Published used-parts warranty' }
const catalog = {
  BRAND_DIRECTORY: [{ slug: 'mazda', label: 'Mazda', count: 999999 }, { slug: 'chevrolet', label: 'Chevrolet', count: 999999 }],
  getBrandLabel: brand => brand === 'mazda' ? 'Mazda' : 'Chevrolet',
  getBrandProductUrl: (brand, product) => `/brands/${brand}/${product.canonicalSlug}`,
  isValidBrand: brand => ['mazda', 'chevrolet'].includes(brand),
  loadDerivedCatalog() { throw new Error('A public request must not read a mutable process-global catalog overlay') },
}
const aliases = load('lib/ai-catalog.ts', {
  '@/lib/brand-catalog': catalog, '@/lib/catalog-fields': { slugifyModel: value => value }, '@/lib/site-policy': policy,
  '@/lib/catalog-index': { CATALOG_INDEX: { makes: [], popular: [{ name: 'ARCHIVED_UNVERIFIED_PART' }] } },
})

function fixture(t) {
  const sql = new DatabaseSync(':memory:');t.after(() => sql.close())
  sql.exec(`CREATE TABLE manual_products(brand TEXT,slug TEXT,name TEXT,model TEXT,year TEXT,category TEXT,price NUMERIC,availability TEXT,quantity INTEGER,source TEXT,publication_state TEXT,updated_at TEXT,private_note TEXT,PRIMARY KEY(brand,slug));
    CREATE TABLE product_overrides(brand TEXT,slug TEXT,title TEXT,price NUMERIC,availability TEXT,hidden INTEGER,PRIMARY KEY(brand,slug));`)
  sql.function('concat_ws', { varargs: true }, (separator, ...parts) => parts.filter(part => part !== null).join(separator))
  let unavailable = false;const calls = []
  const pool = { async query(query, args) {
    calls.push({ query, args });assert.match(query, /^SELECT /)
    if (unavailable) throw new Error('private-storage-password-and-endpoint')
    const params = []
    const translated = query.replace(/m\.brand=ANY\(\$3::text\[\]\)/g, 'm.brand IN (SELECT value FROM json_each($3))')
      .replace(/FROM unnest\(\$6::text\[\]\) AS search\(term\)/g, 'FROM (SELECT value AS term FROM json_each($6)) AS search')
      .replace(/::(?:text\[\]|timestamptz|boolean|text)/g, '').replace(/\bILIKE\b/g, 'LIKE')
      .replace(/\$(\d+)/g, (_, index) => { const value = args[Number(index) - 1];params.push(Array.isArray(value) ? JSON.stringify(value) : typeof value === 'boolean' ? Number(value) : value);return '?' })
    return { rows: sql.prepare(translated).all(...params) }
  } }
  const service = load('lib/public-chat-catalog.ts', {
    '@/lib/db': { pool }, '@/lib/brand-catalog': catalog, '@/lib/ai-catalog': aliases,
    '@/lib/catalog-reset-policy': visibility, '@/lib/site-policy': policy,
  })
  const route = load('app/api/chat/parts/route.ts', { 'next/server': { NextResponse: Response }, '@/lib/public-chat-catalog': service })
  return {
    sql, calls, service, unavailable(value = true) { unavailable = value },
    add(slug, changes = {}) {
      const row = { brand: 'mazda', slug, name: 'Fixture ' + slug, model: 'CX-5', year: '2018', category: 'engine', price: 1500, availability: null, quantity: null, source: 'upload', publicationState: 'legacy', updatedAt: '2026-11-28T01:00:00.000Z', ...changes }
      sql.prepare('INSERT INTO manual_products VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(row.brand, row.slug, row.name, row.model, row.year, row.category, row.price, row.availability, row.quantity, row.source, row.publicationState, row.updatedAt, 'PRIVATE_SUPPLIER_NOTE')
      return row
    },
    override(slug, changes = {}) {
      const row = { brand: 'mazda', title: null, price: null, availability: null, hidden: false, ...changes }
      sql.prepare('INSERT OR REPLACE INTO product_overrides VALUES(?,?,?,?,?,?)').run(row.brand, slug, row.title, row.price, row.availability, Number(row.hidden))
    },
    async get(query = '') { const request = new Request('https://public.example.test/api/chat/parts' + query);request.nextUrl = new URL(request.url);const response = await route.GET(request);return { response, data: await response.json() } },
  }
}

test('public chatbot catalog uses current publication/reset/hidden rules and current brand counts', async t => {
  const f = fixture(t)
  const cases = [f.add('replacement'), f.add('draft-manual', { source: 'manual' }), f.add('published-manual', { source: 'manual', publicationState: 'published' }),
    f.add('archived', { updatedAt: '2026-10-18T00:00:00.000Z' }), f.add('reset-boundary', { updatedAt: visibility.CATALOG_RESET_AT }),
    f.add('unpublished', { publicationState: 'unpublished' }), f.add('published-archived', { publicationState: 'published', updatedAt: '2026-10-18T00:00:00.000Z' }), f.add('hidden')]
  f.override('hidden', { hidden: true });f.add('unknown-brand', { brand: 'not-a-brand' });f.add('other-brand', { brand: 'chevrolet' })
  const expected = cases.filter(row => row.slug !== 'hidden' && visibility.isStorefrontProduct({ ...row, publicationState: row.publicationState || 'legacy' })).map(row => '/brands/mazda/' + row.slug).sort()
  const result = await f.get('?q=fixture&make=mazda');assert.equal(result.response.status, 200)
  assert.deepEqual(result.data.hits.map(row => row.url).sort(), expected);assert.deepEqual(result.data.popular.map(row => row.url).sort(), expected)
  assert.equal(result.data.brands.find(row => row.slug === 'mazda').count, expected.length);assert.equal(result.data.brands.find(row => row.slug === 'chevrolet').count, 1)
  assert.doesNotMatch(JSON.stringify(result.data), /ARCHIVED_UNVERIFIED_PART|PRIVATE_SUPPLIER_NOTE|999999|not-a-brand/)
  assert.equal(result.data.source, 'published_catalog');assert.ok(Number.isFinite(Date.parse(result.data.checkedAt)));assert.equal(result.response.headers.get('cache-control'), 'no-store')
})

test('publication and hide changes appear on the next read without stale overlays or cached counts', async t => {
  const f = fixture(t);f.add('one');f.add('two')
  assert.equal((await f.get('?q=fixture')).data.hits.length, 2)
  f.override('one', { hidden: true });f.sql.prepare("UPDATE manual_products SET publication_state='unpublished' WHERE slug=?").run('two')
  const next = await f.get('?q=fixture');assert.equal(next.response.status, 200);assert.deepEqual(next.data.hits, []);assert.deepEqual(next.data.popular, []);assert.deepEqual(next.data.brands, [])
})

test('stock and prices come from saved fields and overrides without inferring stock from a price', async t => {
  const f = fixture(t);f.add('unknown-stock', { price: 2700 });f.add('zero-stock', { quantity: 0, availability: 'in_stock' });f.add('available', { quantity: 2 });f.add('backordered', { quantity: 4, availability: 'backorder' });f.add('override', { price: 1000 })
  f.override('override', { title: 'Current replacement title', price: 1250.75, availability: 'out_of_stock' })
  const result = (await f.get()).data.popular, get = slug => result.find(row => row.url.endsWith('/' + slug))
  assert.equal(get('unknown-stock').availability, 'call for availability');assert.equal(get('zero-stock').availability, 'out of stock');assert.equal(get('available').availability, 'in stock');assert.equal(get('backordered').availability, 'backorder')
  assert.equal(get('override').availability, 'out of stock');assert.equal(get('override').price, 1250.75);assert.equal(get('override').name, 'Current replacement title');assert.equal(get('override').compatibility, '')
})

test('public search is bounded and handles brand aliases, year and category filters', async t => {
  const f = fixture(t);for (let i = 0; i < 35; i++) f.add('engine-' + i, { brand: 'chevrolet', model: 'Silverado' })
  f.add('transmission', { brand: 'chevrolet', category: 'transmission' });f.add('wrong-year', { brand: 'chevrolet', year: '2019' });f.add('wrong-make')
  const result = await f.get('?q=' + encodeURIComponent('I need a 2018 Chevy engine') + '&make=Chevy&category=engine')
  assert.equal(result.response.status, 200);assert.equal(result.data.hits.length, 12);assert.equal(result.data.popular.length, 8);assert.ok(result.data.hits.every(row => row.year === '2018' && row.brandLabel === 'Chevrolet' && row.category === 'engine'))
  assert.equal((await f.get('?make=not-a-brand')).data.hits.length, 0)
  const transmissions = await f.get('?category=transmission');assert.equal(transmissions.data.popular.length, 1);assert.equal(transmissions.data.popular[0].category, 'transmission')
})

test('wildcards and hostile query text stay literal bound values', async t => {
  const f = fixture(t);f.add('percent', { name: 'Fixture 100% matched' });f.add('other', { name: 'Fixture 1000 unrelated' })
  const literal = await f.get('?q=' + encodeURIComponent('100%'));assert.deepEqual(literal.data.hits.map(row => row.url), ['/brands/mazda/percent'])
  const hostile = await f.get('?q=' + encodeURIComponent("%' OR 1=1; DROP TABLE manual_products; --"));assert.equal(hostile.response.status, 200);assert.deepEqual(hostile.data.hits, [])
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM manual_products').get().n, 2);assert.ok(f.calls.every(call => !call.query.includes('DROP TABLE')))
})

test('storage failure returns a clear uncached 503 without private errors or an invented empty catalog', async t => {
  const f = fixture(t);f.add('current');assert.equal((await f.get()).data.popular.length, 1);f.unavailable()
  const failed = await f.get('?q=current');assert.equal(failed.response.status, 503);assert.equal(failed.data.code, 'CATALOG_UNAVAILABLE');assert.match(failed.data.error, /could not be verified/)
  assert.doesNotMatch(JSON.stringify(failed.data), /private-storage-password-and-endpoint/);assert.ok(!Object.hasOwn(failed.data, 'hits'));assert.ok(!Object.hasOwn(failed.data, 'popular'));assert.equal(failed.response.headers.get('cache-control'), 'no-store');assert.match(failed.response.headers.get('x-robots-tag'), /noindex/)
  f.unavailable(false);f.sql.exec('DELETE FROM manual_products');const empty = await f.get();assert.equal(empty.response.status, 200);assert.deepEqual(empty.data.popular, []);assert.deepEqual(empty.data.brands, [])
})
