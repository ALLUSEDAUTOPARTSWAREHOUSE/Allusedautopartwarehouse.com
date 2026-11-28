const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name === 'server-only') return {}
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    throw new Error(`Unexpected dependency: ${name}`)
  }, module, module.exports)
  return module.exports
}

const indexing = load('lib/indexing-policy.ts')
const visibility = load('lib/catalog-reset-policy.ts')
const catalog = {
  BRAND_DIRECTORY: [{ slug: 'acura', label: 'Acura' }, { slug: 'mazda', label: 'Mazda' }],
  getBrandProductUrl: (brand, product) => `/brands/${brand}/${product.canonicalSlug}`,
}
const date = '2026-11-28T01:00:00.000Z'

function fixture(t) {
  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec(`CREATE TABLE manual_products(brand TEXT,slug TEXT,source TEXT,publication_state TEXT,updated_at TEXT,PRIMARY KEY(brand,slug));
    CREATE TABLE product_overrides(brand TEXT,slug TEXT,hidden INTEGER,updated_at TEXT,PRIMARY KEY(brand,slug));`)
  let unavailable = false
  const calls = []
  const pool = { async query(sql, args) {
    calls.push({ sql, args })
    if (unavailable) throw new Error('private database endpoint and credentials')
    const parameters = []
    const translated = sql.replace(/::(?:boolean|timestamptz)/g, '').replace(/\$(\d+)/g, (_, n) => {
      const value = args[Number(n) - 1]
      parameters.push(typeof value === 'boolean' ? Number(value) : value)
      return '?'
    })
    const rows = database.prepare(translated).all(...parameters).map(row => ({
      ...row, updated_at: new Date(row.updated_at), override_updated_at: row.override_updated_at ? new Date(row.override_updated_at) : null,
    }))
    return { rows }
  } }
  const service = load('lib/sitemap-products.ts', {
    '@/lib/db': { pool }, '@/lib/catalog-reset-policy': visibility,
    '@/lib/brand-catalog': catalog, '@/lib/indexing-policy': indexing,
  })
  const route = load('app/sitemaps/[brand]/route.ts', {
    'next/server': { NextResponse: Response }, '@/lib/brand-catalog': catalog,
    '@/lib/indexing-policy': indexing, '@/lib/sitemap-products': service,
  })
  const insert = database.prepare('INSERT INTO manual_products VALUES(?,?,?,?,?)')
  return {
    database, calls, service, route, setUnavailable: () => { unavailable = true },
    add(slug, changes = {}) {
      const row = { brand: 'acura', slug, source: 'upload', publicationState: 'legacy', updatedAt: date, ...changes }
      insert.run(row.brand, row.slug, row.source, row.publicationState, row.updatedAt)
      return row
    },
    hide(slug, hidden = true, changedAt = date) {
      database.prepare('INSERT OR REPLACE INTO product_overrides VALUES(?,?,?,?)').run('acura', slug, Number(hidden), changedAt)
    },
    get(query = '', brand = 'acura') {
      return route.GET(new Request(`https://preview.example.test/sitemaps/${brand}${query}`), { params: Promise.resolve({ brand }) })
    },
  }
}

test('product sitemap SQL follows storefront publication/reset and hide policy, scoped to the requested brand', async t => {
  const f = fixture(t)
  const cases = [
    f.add('replacement-upload'),
    f.add('manual-draft', { source: 'manual' }),
    f.add('published-manual', { source: 'manual', publicationState: 'published' }),
    f.add('retired-upload', { updatedAt: '2026-10-18T01:00:00.000Z' }),
    f.add('at-reset', { updatedAt: visibility.CATALOG_RESET_AT }),
    f.add('unpublished-upload', { publicationState: 'unpublished' }),
    f.add('published-archived', { updatedAt: '2026-10-18T01:00:00.000Z', publicationState: 'published' }),
    f.add('legacy-null', { publicationState: null }),
    f.add('hidden-upload'),
  ]
  f.add('another-brand', { brand: 'mazda', publicationState: 'published' })
  f.hide('hidden-upload')
  const result = await f.service.listProductSitemapEntries('acura')
  const expected = cases.filter(row => row.slug !== 'hidden-upload' && visibility.isStorefrontProduct({ ...row, publicationState: row.publicationState ?? 'legacy' })).map(row => `${indexing.PUBLIC_SITE_URL}/brands/acura/${row.slug}`).sort()
  assert.deepEqual(result.entries.map(entry => entry.url), expected)
  assert.equal(result.total, expected.length)
  assert.equal(f.calls.length, 1, 'visibility, dates and count must share one SQL snapshot')
})

test('product sitemap uses saved source/override dates and reflects unpublication on its next read', async t => {
  const f = fixture(t)
  f.add('edited')
  f.hide('edited', false, '2026-11-28T02:00:00.000Z')
  const before = await f.service.listProductSitemapEntries('acura')
  assert.equal(before.entries[0].lastModified, '2026-11-28T02:00:00.000Z')
  f.database.prepare("UPDATE manual_products SET publication_state='unpublished' WHERE slug='edited'").run()
  assert.deepEqual(await f.service.listProductSitemapEntries('acura'), { entries: [], total: 0 })
})

test('product sitemap encodes the product path and rejects URLs beyond protocol limits', async t => {
  const f = fixture(t)
  const slug = 'é & part?finish=1#details'
  f.add(slug, { publicationState: 'published' })
  const result = await f.service.listProductSitemapEntries('acura')
  assert.equal(result.entries[0].url, `${indexing.PUBLIC_SITE_URL}/brands/acura/${encodeURIComponent(slug)}`)
  f.add('x'.repeat(2048), { publicationState: 'published' })
  await assert.rejects(() => f.service.listProductSitemapEntries('acura'), /sitemap limit/)
})

test('sitemap returns current canonical XML with factual dates and no stale publication cache', async t => {
  const f = fixture(t)
  f.add('engine')
  const response = await f.get()
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const xml = await response.text()
  assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/)
  assert.ok(xml.includes(`<loc>${indexing.PUBLIC_SITE_URL}/brands/acura/engine</loc>`))
  assert.ok(xml.includes(`<lastmod>${date}</lastmod>`))
  assert.doesNotMatch(xml, /preview\.example/)
  assert.equal(f.route.dynamic, 'force-dynamic')
})

test('storage failure reports503 with retry guidance instead of an empty successful sitemap', async t => {
  const f = fixture(t)
  f.setUnavailable()
  const response = await f.get()
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('retry-after'), '300')
  const body = await response.text()
  assert.doesNotMatch(body, /urlset|credentials|endpoint/)
})

test('unknown brand and malformed pagination fail before querying publication storage', async t => {
  const f = fixture(t)
  assert.equal((await f.get('', 'unknown')).status, 404)
  for (const query of ['?page=0', '?page=-1', '?page=1.5', '?page=01', '?page=', '?page=50001', '?page=1&page=2']) {
    assert.equal((await f.get(query)).status, 400, query)
  }
  assert.equal(f.calls.length, 0)
})

test('large brands produce a discoverable index and bounded SQL pages without truncating public products', async t => {
  const f = fixture(t)
  const total = f.service.PRODUCT_SITEMAP_PAGE_SIZE + 2
  f.database.exec('BEGIN')
  for (let index = 0; index < total; index++) f.add(`engine-${String(index).padStart(5, '0')}`)
  f.database.exec('COMMIT')
  const first = await f.service.listProductSitemapEntries('acura', 1)
  assert.equal(first.total, total)
  assert.equal(first.entries.length, f.service.PRODUCT_SITEMAP_PAGE_SIZE)
  const last = await f.service.listProductSitemapEntries('acura', 2)
  assert.equal(last.entries.length, 2)
  assert.equal(last.total, total)
  assert.equal(new Set([...first.entries, ...last.entries].map(entry => entry.url)).size, total)
  const index = await (await f.get()).text()
  assert.match(index, /<sitemapindex /)
  assert.ok(index.includes(`${indexing.PUBLIC_SITE_URL}/sitemaps/acura?page=1`))
  assert.ok(index.includes(`${indexing.PUBLIC_SITE_URL}/sitemaps/acura?page=2`))
  const page = await (await f.get('?page=2')).text()
  assert.equal((page.match(/<url>/g) || []).length, 2)
  assert.equal((await f.get('?page=3')).status, 404)
})

test('an actually empty published catalog is distinguished from unavailable storage', async t => {
  const f = fixture(t)
  f.add('only-draft', { source: 'manual' })
  const response = await f.get()
  assert.equal(response.status, 200)
  assert.doesNotMatch(await response.text(), /<url>|<lastmod>/)
  assert.equal((await f.get('?page=2')).status, 404)
})

test('main sitemap contains public canonical routes only and does not reintroduce retired sheet products or fabricated edit dates', () => {
  const main = load('app/sitemap.ts', {
    '@/lib/data': load('lib/data.ts'), '@/lib/brand-catalog': catalog, '@/lib/indexing-policy': indexing,
  }).default()
  assert.equal(new Set(main.map(entry => entry.url)).size, main.length)
  assert.ok(main.some(entry => entry.url === `${indexing.PUBLIC_SITE_URL}/parts-guides`))
  for (const entry of main) {
    const url = new URL(entry.url)
    assert.equal(url.origin, indexing.PUBLIC_SITE_URL)
    assert.equal(entry.lastModified, undefined)
    assert.ok(!indexing.PRIVATE_PAGE_PREFIXES.some(prefix => url.pathname === prefix || url.pathname.startsWith(prefix + '/')), entry.url)
    assert.ok(!/^\/brands\/[^/]+\//.test(url.pathname), 'product publication belongs to the live brand sitemap')
    assert.ok(!['/parts', '/parts/engines', '/parts/transmissions'].includes(url.pathname), 'redirect-only routes must not be advertised')
  }
})

test('private response headers cover nested portals, knowledge, account and invoice routes without blocking public pages or images', async () => {
  const config = load('next.config.ts', { 'eve/next': { withEve: value => value }, './lib/indexing-policy': indexing }).default
  const rules = await config.headers()
  function robotValue(path, host = 'www.allusedautopartswarehouse.com') {
    return rules.filter(rule => pathToRegexp(rule.source).test(path) && (!rule.has || rule.has.every(condition => condition.type === 'host' && condition.value === host)))
      .flatMap(rule => rule.headers).find(header => header.key.toLowerCase() === 'x-robots-tag')?.value
  }
  for (const path of ['/admin', '/admin/knowledge', '/staff/login', '/staff/knowledge', '/account/login', '/sign-in', '/sign-up', '/customer/dashboard', '/invoice/123', '/orders/verify', '/chat/history']) {
    assert.equal(robotValue(path), indexing.PRIVATE_ROBOTS_HEADER, path)
  }
  for (const path of ['/', '/about', '/brands/acura/engine', '/parts-guides/public-guide', '/api/product-image/acura/engine', '/staffing', '/sitemap.xml', '/robots.txt']) {
    assert.equal(robotValue(path), undefined, path)
  }
  assert.equal(robotValue('/', 'admin.allusedautopartswarehouse.com'), indexing.PRIVATE_ROBOTS_HEADER)
})

test('robots lets crawlers read private noindex responses, retains product image access and advertises only canonical sitemaps', () => {
  const robots = load('app/robots.ts', { '@/lib/brand-catalog': catalog, '@/lib/indexing-policy': indexing }).default()
  assert.deepEqual(robots.rules[0].allow, ['/', '/api/product-image/'])
  assert.ok(robots.rules[0].disallow.includes('/api/'))
  for (const prefix of indexing.PRIVATE_PAGE_PREFIXES) assert.ok(!robots.rules[0].disallow.some(path => prefix.startsWith(path)))
  assert.deepEqual(robots.sitemap, [`${indexing.PUBLIC_SITE_URL}/sitemap.xml`, `${indexing.PUBLIC_SITE_URL}/sitemaps/acura`, `${indexing.PUBLIC_SITE_URL}/sitemaps/mazda`])
})
