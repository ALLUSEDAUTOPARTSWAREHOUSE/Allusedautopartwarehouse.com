const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } })
  new Function('require', 'module', 'exports', outputText)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/product-editor-policy.ts')
const visibility = load('lib/catalog-reset-policy.ts')
const fields = load('lib/catalog-fields.ts')
const target = { kind: 'catalog', brand: 'mazda', slug: 'engine-one' }
const owner = { email: 'owner@example.test', source: 'owner', sessionVersion: 0 }
function fixture() {
  const db = new DatabaseSync(':memory:')
  let session = owner, lock = Promise.resolve(), tick = 0, failAudit = false, loseCommit = false, serializeFailure = false, catalogPause = null, verifiedStaff = undefined
  db.function('test_now', () => `2026-11-28T10:00:${String(Math.floor(++tick / 1000)).padStart(2, '0')}.${String(tick % 1000).padStart(3, '0')}Z`)
  db.exec(`CREATE TABLE manual_products(id INTEGER PRIMARY KEY AUTOINCREMENT,brand TEXT,slug TEXT,name TEXT,description TEXT,price NUMERIC,image_url TEXT,category TEXT,model TEXT,year TEXT,source TEXT DEFAULT 'manual',gallery TEXT DEFAULT '[]',availability TEXT,quantity INTEGER,condition TEXT,publication_state TEXT DEFAULT 'legacy',published_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(brand,slug));
    CREATE TABLE product_overrides(brand TEXT,slug TEXT,title TEXT,description TEXT,price NUMERIC,image_url TEXT,availability TEXT,hidden INTEGER DEFAULT 0,exclude_from_feed INTEGER DEFAULT 0,notes TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(brand,slug));
    CREATE TABLE listings(id TEXT PRIMARY KEY,sellerId TEXT,sku TEXT,title TEXT,description TEXT,category TEXT,price NUMERIC NOT NULL,quantity INTEGER NOT NULL,images TEXT,specifications TEXT,condition TEXT,status TEXT,updatedAt TEXT);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,password_hash TEXT,session_version INTEGER);
    CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER);
    INSERT INTO admin_security_settings VALUES(1,0);
    INSERT INTO staff_credentials VALUES('staff_all','private-credential-hash',4);
    CREATE TABLE product_publication_links(listing_id TEXT PRIMARY KEY,brand TEXT,slug TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(brand,slug));
    CREATE TABLE product_editor_drafts(target_key TEXT PRIMARY KEY,values_json TEXT,revision TEXT,actor_id TEXT,updated_at TEXT);
    CREATE TABLE product_editor_events(id TEXT PRIMARY KEY,target_key TEXT,actor_id TEXT,actor_email TEXT,actor_name TEXT,actor_role TEXT,intent TEXT,payload_hash TEXT,previous_version TEXT,next_version TEXT,changed_fields TEXT,response_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO manual_products(brand,slug,name,description,price,category,source,quantity,updated_at) VALUES('mazda','engine-one','Mazda engine one','Original product description',1200,'engine','upload',2,'2026-10-20T00:00:00Z');
    INSERT INTO manual_products(brand,slug,name,price,category,source,updated_at) VALUES('mazda','manual-draft','Unpublished manual engine',900,'engine','manual','2026-11-27T00:00:00Z'),('mazda','archived','Archived engine',800,'engine','upload','2026-10-18T00:00:00Z');
    INSERT INTO listings VALUES('listing_1','seller_original','SKU-ORIGINAL','Inventory engine','Original inventory details','engine',975,3,'["https://images.example.test/engine.jpg"]','{"model":"MX-5","year":"2012","vin":"preserved-internal-value","custom":"keep"}','used','active','2026-11-27T00:00:00Z');
    INSERT INTO staff_members VALUES('staff_all','Live Staff Name','staff@example.test','sales_agent','active','all');`)
  const calls = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (sql.includes('pg_advisory_xact_lock')) {
      if (catalogPause) {
        // Model another transaction committing a revocation while this request
        // waits for the shared catalog lock, before any product write.
        const pause = catalogPause; catalogPause = null; db.exec('ROLLBACK'); pause.reached(); await pause.wait; db.exec('BEGIN')
      }
      return { rows: [] }
    }
    if (serializeFailure && sql.includes('INSERT INTO public.product_overrides')) throw Object.assign(Error('Concurrent legacy override insertion'), { code: '40001' })
    if (failAudit && sql.includes('INSERT INTO public.product_editor_events')) throw Error('private provider error that must not be returned')
    const values = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR (?:UPDATE|SHARE)(?: OF [\w,]+)?/g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replace(/to_jsonb\(m\)->>'publication_state'/g, 'm.publication_state')
      .replace(/\(\(CASE WHEN jsonb_typeof\(specifications::jsonb\)='object' THEN specifications::jsonb ELSE '\{\}'::jsonb END\) \|\| \$10::jsonb\)::json/g, "json_patch(CASE WHEN json_type(specifications)='object' THEN specifications ELSE '{}' END,$10)")
      .replace(/::(?:jsonb|json|text|timestamptz)/g, '').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1]; values.push(value === true ? 1 : value === false ? 0 : value ?? null); return '?' })
    try {
      const rows = db.prepare(translated).all(...values).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key,
        ['hidden', 'exclude_from_feed'].includes(key) && value !== null ? Boolean(value) :
          ['gallery', 'images', 'values_json', 'response_json'].includes(key) && typeof value === 'string' ? JSON.parse(value) :
            /_at$/.test(key) && value ? new Date(value) : value])))
      return { rows, rowCount: rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      throw error
    }
  }
  const database = { query: (sql, args) => query(sql, args), async connect() {
    let unlock
    return { async query(sql, args) {
      if (sql.startsWith('BEGIN')) { assert.equal(sql, 'BEGIN ISOLATION LEVEL REPEATABLE READ'); const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec('BEGIN'); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') {
        try { db.exec(sql); if (sql === 'COMMIT' && loseCommit) { loseCommit = false; throw Error('acknowledgment lost') } } finally { unlock?.(); unlock = null }
        return { rows: [] }
      }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const catalog = load('lib/brand-catalog.ts', { 'server-only': {}, '@/lib/catalog-reset-policy': visibility, '@/lib/catalog-fields': fields })
  const module = load('lib/product-editor.ts', { 'server-only': {}, '@/lib/db': { pool: database }, '@/lib/admin-auth': { getAdminSession: async () => session }, '@/lib/staff-auth': { getStaffSession: async () => verifiedStaff }, '@/lib/brand-catalog': catalog, '@/lib/catalog-reset-policy': visibility, '@/lib/product-editor-policy': policy })
  const service = module.createProductEditorService({ database, session: async () => session })
  const manual = load('lib/manual-products.ts', { 'server-only': {}, xlsx: {}, '@/lib/db': { pool: database }, '@/lib/catalog-reset-policy': visibility, '@/lib/brand-catalog': catalog })
  const merchant = load('lib/merchant.ts', { 'server-only': {}, react: { cache: fn => fn }, '@/lib/db': { pool: database }, '@/lib/catalog-fields': fields, '@/lib/brand-catalog': catalog, '@/lib/manual-products': manual })
  const pricing = load('lib/order-pricing.ts', { 'server-only': {}, '@/lib/brand-catalog': catalog, '@/lib/catalog-fields': fields, '@/lib/merchant': merchant, '@/lib/manual-products': manual, '@/lib/site-policy': { SHIPPING: { price: 100 }, RESERVE_SHIPPING: { standard: { price: 0 }, liftgate: { price: 100 } } } })
  const feed = load('app/feeds/google-shopping.xml/route.ts', { 'next/server': { after: () => {} }, '@/lib/site-policy': load('lib/site-policy.ts'), '@/lib/brand-catalog': catalog, '@/lib/catalog-fields': fields, '@/lib/merchant': merchant, '@/lib/manual-products': manual })
  const resolver = load('lib/uploaded-product-link.ts', { 'server-only': {}, '@/lib/db': { pool: database }, '@/lib/brand-catalog': catalog, '@/lib/catalog-reset-policy': visibility })
  const legacy = load('lib/legacy-product-url.ts', { 'server-only': {}, '@/lib/brand-catalog': catalog, '@/lib/catalog-reset-policy': visibility, '@/lib/uploaded-product-link': resolver })
  const http = load('lib/product-editor-http.ts', { '@/lib/product-editor': module })
  const route = load('app/api/admin/product-editor/route.ts', { 'next/cache': { revalidatePath: (...args) => revalidated.push(args) }, '@/lib/admin-auth': { getAdminSession: async () => session }, '@/lib/product-editor': service, '@/lib/product-editor-http': http })
  return { db, calls, revalidated, service, defaultService: module, manual, catalog, merchant, pricing, resolver, legacy, route, feed,
    setSession(value) { session = value }, setVerifiedStaff(value) { verifiedStaff = value },
    pauseCatalogLock() { let reached, release; const ready = new Promise(resolve => { reached = resolve }); const wait = new Promise(resolve => { release = resolve }); catalogPause = { reached, wait }; return { reached: ready, release } }, failAudit(value) { failAudit = value }, loseCommit() { loseCommit = true },
    serializeFailure(value) { serializeFailure = value },
    events: () => db.prepare('SELECT * FROM product_editor_events ORDER BY rowid').all(),
    source: (slug = 'engine-one') => db.prepare('SELECT * FROM manual_products WHERE slug=?').get(slug),
  }
}
const change = (document, changes = {}, intent = 'publish') => ({ requestId: randomUUID(), target: document.target, expectedVersion: document.version, intent, values: { ...document.values, ...changes } })
const request = (body, origin = 'https://admin.example.test') => new Request('https://admin.example.test/api/admin/product-editor', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('image and product validation rejects active URLs, private addresses, traversal, invalid money, unknown keys and contradictory stock', () => {
  for (const url of ['https://images.example.test/part.jpg', '/product-images/engine/photo.webp']) assert.equal(policy.isProductImageUrl(url), true)
  for (const url of ['http://images.example.test/x.jpg', '//evil.example/x.png', 'javascript:alert(1)', 'data:image/svg+xml,test', 'https://user:password@images.example.test/x', 'https://127.0.0.1/x', 'https://localhost/x', '/uploads/../private.png', '/api/customer/dashboard', 'https://images.example.test/x\n']) assert.equal(policy.isProductImageUrl(url), false, url)
  const values = { title: 'Part', description: '', price: 20.25, images: [], category: 'engine', model: '', year: '', availability: 'in_stock', quantity: 1, condition: 'used', brand: 'mazda', excludeFromFeed: false }
  for (const invalid of [{ price: 12.345 }, { quantity: 0 }, { actorId: 'forged' }, { images: Array(9).fill('https://images.example.test/photo.jpg') }]) assert.equal(policy.productEditorValuesSchema.safeParse({ ...values, ...invalid }).success, false)
  assert.equal(policy.productEditorValuesSchema.safeParse({ ...values, quantity: 0, availability: 'out_of_stock' }).success, true)
})

test('anonymous and limited sessions cannot read or change product records', async () => {
  const f = fixture(); f.setSession(null)
  await assert.rejects(f.service.getProductEditor(target), error => error.status === 401)
  await assert.rejects(f.service.mutateProductEditor({}), error => error.status === 401)
  assert.equal(f.calls.length, 0)
  const response = await f.route.POST(request({})); assert.equal(response.status, 401)
  assert.equal(f.events().length, 0); f.db.close()
})

test('draft saves only private storage and audit, while public detail, price and feed keep the existing product', async () => {
  const f = fixture(), before = await f.service.getProductEditor(target), source = f.source()
  const result = await f.service.mutateProductEditor(change(before, { title: 'PRIVATE DRAFT', price: 1500.50, images: ['https://images.example.test/draft.jpg'] }, 'save_draft'))
  assert.equal(result.document.values.title, before.values.title); assert.equal(result.document.draft.title, 'PRIVATE DRAFT')
  assert.notEqual(result.document.version, before.version); assert.deepEqual(f.source(), source)
  await f.manual.primeManualOverlay('mazda')
  const product = f.catalog.getBrandProductBySlug('mazda', 'engine-one')
  assert.equal(product.name, 'Mazda engine one'); assert.equal(product.price, 1200)
  assert.equal(f.catalog.getBrandProductBySlug('mazda', 'manual-draft'), undefined)
  assert.equal(f.catalog.getBrandProductBySlug('mazda', 'archived'), undefined)
  assert.equal(f.events()[0].intent, 'save_draft'); f.db.close()
})

test('publication updates the shared catalog, real image gallery, feed and authoritative checkout price together', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target)
  const result = await f.service.mutateProductEditor(change(document, { title: 'Reviewed engine', price: 1375.25, images: ['https://images.example.test/front.jpg', 'https://images.example.test/rear.jpg'], model: 'MX-5', year: '2012', quantity: 2, condition: 'refurbished' }))
  assert.equal(result.document.publication.published, true); assert.equal(result.document.publication.publicPath, '/brands/mazda/engine-one')
  assert.equal(result.document.draft, null); assert.equal(f.source().source, 'upload', 'source provenance is preserved')
  await f.manual.primeManualOverlay('mazda')
  const product = f.catalog.getBrandProductBySlug('mazda', 'engine-one'), override = await f.merchant.getProductOverride('mazda', 'engine-one')
  assert.equal(product.name, 'Reviewed engine'); assert.equal(product.price, 1375.25); assert.equal(product.stockQuantity, 2)
  assert.equal(product.condition, 'refurbished'); assert.deepEqual(product.images, ['https://images.example.test/front.jpg', 'https://images.example.test/rear.jpg'])
  const effective = f.merchant.getEffectiveProduct('mazda', product, override)
  assert.equal(effective.price, 1375.25); assert.equal(effective.imageUrl, product.images[0]); assert.equal(f.merchant.isFeedEligible(effective), true)
  assert.equal(effective.condition, 'refurbished'); assert.deepEqual(effective.additionalImageUrls, [product.images[1]])
  const oldPrice = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1200, quantity: 1 }])
  assert.equal(oldPrice.ok, false); assert.match(oldPrice.error, /price.*changed/)
  const priced = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1375.25, quantity: 1 }])
  assert.equal(priced.ok, true); assert.equal(priced.lines[0].unitPrice, 1375.25)
  assert.equal(f.events().length, 1); assert.equal(f.events()[0].actor_id, 'admin:owner@example.test'); f.db.close()
})

test('checkout counts duplicate product lines against saved stock and blocks zero stock and backorders', async () => {
  const f = fixture()
  const duplicate = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1200, quantity: 2 }, { id: 'engine-one', make: 'mazda', price: 1200, quantity: 1 }])
  assert.equal(duplicate.ok, false); assert.match(duplicate.error, /Only 2/)
  for (const stock of [{ quantity: 0, availability: 'out_of_stock' }, { quantity: 2, availability: 'backorder' }]) {
    const document = await f.service.getProductEditor(target)
    await f.service.mutateProductEditor(change(document, stock))
    const priced = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1200, quantity: 1 }])
    assert.equal(priced.ok, false); assert.match(priced.error, /unavailable/)
  }
  f.db.close()
})

test('checkout rereads manual source and override together after a concurrent publication, instead of applying a stale price map', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target)
  await f.service.mutateProductEditor(change(document, { price: 1200 }))
  const original = f.merchant.getAllOverrides
  f.merchant.getAllOverrides = async () => {
    const stale = await original()
    f.db.exec("UPDATE manual_products SET price=1600 WHERE slug='engine-one'; UPDATE product_overrides SET price=1600 WHERE slug='engine-one'")
    return stale
  }
  const old = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1200, quantity: 1 }])
  assert.equal(old.ok, false); assert.match(old.error, /price.*changed/)
  const current = await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1600, quantity: 1 }])
  assert.equal(current.ok, true); assert.equal(current.lines[0].unitPrice, 1600)
  assert.ok(f.calls.some(call => call.sql.includes('o.price AS override_price') && call.sql.includes('FROM manual_products m LEFT JOIN product_overrides')))
  f.db.close()
})

test('the actual XML feed reflects published gallery, condition, availability and generic part category, then removes an unpublished item', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target)
  const saved = await f.service.mutateProductEditor(change(document, { category: 'headlight', condition: 'new', images: ['/uploads/headlight.webp', 'https://images.example.test/headlight-side.jpg'], quantity: 0, availability: 'out_of_stock' }))
  const response = await f.feed.GET(new Request('https://store.example.test/feeds/google-shopping.xml?brand=mazda'))
  assert.equal(response.status, 200)
  const xml = await response.text()
  assert.match(xml, /<g:condition>new<\/g:condition>/); assert.match(xml, /<g:availability>out_of_stock<\/g:availability>/)
  assert.match(xml, /<g:image_link>https:\/\/www\.allusedautopartswarehouse\.com\/uploads\/headlight.webp<\/g:image_link>/)
  assert.match(xml, /<g:additional_image_link>https:\/\/images.example.test\/headlight-side.jpg<\/g:additional_image_link>/)
  assert.match(xml, /<g:custom_label_1>headlight<\/g:custom_label_1>/)
  assert.doesNotMatch(xml, /Motor Vehicle Engine Parts/)
  await f.service.mutateProductEditor({ requestId: randomUUID(), target, expectedVersion: saved.document.version, intent: 'unpublish' })
  const hiddenXml = await (await f.feed.GET(new Request('https://store.example.test/feeds/google-shopping.xml?brand=mazda'))).text()
  assert.doesNotMatch(hiddenXml, /<item>/); f.db.close()
})

test('explicit publication can publish one manual product without reviving archived rows; null price stays quote-only', async () => {
  const f = fixture(), document = await f.service.getProductEditor({ ...target, slug: 'manual-draft' })
  assert.equal(document.publication.published, false)
  await f.service.mutateProductEditor(change(document, { price: null, quantity: 1 }))
  await f.manual.primeManualOverlay('mazda')
  const product = f.catalog.getBrandProductBySlug('mazda', 'manual-draft')
  assert.ok(product); assert.equal(product.salesMode, 'quote'); assert.equal(f.source('manual-draft').source, 'manual')
  assert.equal(f.catalog.getBrandProductBySlug('mazda', 'archived'), undefined)
  assert.equal(await f.resolver.resolveUploadedProductLink('manual-draft'), '/brands/mazda/manual-draft')
  const reserved = await f.pricing.priceReservationCart([{ id: 'manual-draft', make: 'mazda', quantity: 2 }], 'standard')
  assert.equal(reserved.ok, false); assert.match(reserved.error, /stock quantity/)
  assert.equal((await f.pricing.priceReservationCart([{ id: 'manual-draft', make: 'mazda', quantity: 1 }], 'standard')).ok, true)
  f.db.close()
})

test('unpublishing blocks canonical catalog, legacy redirect, feed and checkout even if a legacy override is reset', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target)
  await f.manual.primeManualOverlay('mazda')
  assert.equal(await f.legacy.resolveLegacyProductUrl('manual-engine-one'), '/brands/mazda/engine-one')
  const result = await f.service.mutateProductEditor({ requestId: randomUUID(), target, expectedVersion: document.version, intent: 'unpublish' })
  assert.equal(result.document.publication.published, false); assert.equal(f.source().publication_state, 'unpublished')
  f.db.exec("DELETE FROM product_overrides WHERE brand='mazda' AND slug='engine-one'")
  assert.ok(f.catalog.getBrandProductBySlug('mazda', 'engine-one'), 'this process still has the old overlay before its next public read')
  assert.equal(await f.legacy.resolveLegacyProductUrl('manual-engine-one'), null, 'legacy route checks live state rather than trusting its cached overlay')
  await f.manual.primeManualOverlay('mazda')
  assert.equal(f.catalog.getBrandProductBySlug('mazda', 'engine-one'), undefined)
  assert.equal(f.catalog.loadBrandCatalog('mazda').count, 0)
  assert.equal(await f.resolver.resolveUploadedProductLink('engine-one'), null)
  assert.equal((await f.pricing.priceCart([{ id: 'engine-one', make: 'mazda', price: 1200, quantity: 1 }])).ok, false)
  f.db.close()
})

test('listing publication requires explicit brand and maps exact identity while preserving seller, SKU and unrelated specifications', async () => {
  const f = fixture(), listingTarget = { kind: 'listing', id: 'listing_1' }, document = await f.service.getProductEditor(listingTarget)
  assert.equal(document.values.brand, ''); assert.equal(document.publication.publicPath, null)
  await assert.rejects(f.service.mutateProductEditor(change(document)), error => error.status === 400)
  await assert.rejects(f.service.mutateProductEditor(change(document, { brand: 'mazda', quantity: null })), error => error.status === 400)
  const result = await f.service.mutateProductEditor(change(document, { brand: 'mazda', price: 985.75 }))
  assert.match(result.document.publication.publicPath, /^\/brands\/mazda\/inventory-[a-f0-9]{24}$/)
  const row = f.db.prepare('SELECT * FROM listings WHERE id=?').get('listing_1')
  assert.equal(row.sellerId, 'seller_original'); assert.equal(row.sku, 'SKU-ORIGINAL'); assert.equal(row.price, 985.75)
  assert.equal(JSON.parse(row.specifications).vin, 'preserved-internal-value'); assert.equal(JSON.parse(row.specifications).custom, 'keep')
  assert.doesNotMatch(JSON.stringify(result.document), /preserved-internal-value|seller_original/)
  const slug = result.document.publication.publicPath.split('/').pop()
  const catalogDocument = await f.service.getProductEditor({ kind: 'catalog', brand: 'mazda', slug })
  await f.service.mutateProductEditor(change(catalogDocument, { title: 'Edited canonical title', price: 1000 }))
  assert.equal(f.db.prepare('SELECT title FROM listings WHERE id=?').get('listing_1').title, 'Edited canonical title')
  const latest = await f.service.getProductEditor(listingTarget)
  await assert.rejects(f.service.mutateProductEditor(change(latest, { brand: 'honda' })), error => error.status === 400)
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM product_publication_links').get().n, 1)
  f.db.close()
})

test('optimistic versions reject concurrent saves and changed source data; identical requests replay only once', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target), first = change(document, { title: 'One' }, 'save_draft'), second = change(document, { title: 'Two' }, 'save_draft')
  const results = await Promise.allSettled([f.service.mutateProductEditor(first), f.service.mutateProductEditor(second)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'PRODUCT_STALE')
  const duplicate = await f.service.mutateProductEditor(first)
  assert.equal(duplicate.duplicate, true); assert.equal(f.events().length, 1)
  await assert.rejects(f.service.mutateProductEditor({ ...first, values: { ...first.values, title: 'Different payload' } }), error => error.code === 'REQUEST_CONFLICT')
  const latest = await f.service.getProductEditor(target)
  f.db.exec("UPDATE manual_products SET price=1700 WHERE slug='engine-one'")
  await assert.rejects(f.service.mutateProductEditor(change(latest)), error => error.code === 'PRODUCT_STALE')
  assert.equal(f.source().price, 1700); f.db.close()
})

test('audit failure rolls back listing, catalog, link and draft changes atomically', async () => {
  const f = fixture(), document = await f.service.getProductEditor({ kind: 'listing', id: 'listing_1' })
  f.failAudit(true)
  await assert.rejects(f.service.mutateProductEditor(change(document, { brand: 'mazda', title: 'Must roll back' })), error => error.status === 503 && !error.message.includes('private provider'))
  assert.equal(f.db.prepare('SELECT title FROM listings WHERE id=?').get('listing_1').title, 'Inventory engine')
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM product_publication_links').get().n, 0)
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM manual_products').get().n, 3)
  assert.equal(f.events().length, 0); f.db.close()
})

test('lost commit acknowledgments can replay the exact request without a second publication or audit event', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target), input = change(document, { title: 'Committed once' })
  f.loseCommit()
  await assert.rejects(f.service.mutateProductEditor(input), error => error.code === 'PRODUCT_SAVE_UNCERTAIN')
  assert.equal(f.source().name, 'Committed once')
  const replay = await f.service.mutateProductEditor(input)
  assert.equal(replay.duplicate, true); assert.equal(f.events().length, 1); f.db.close()
})

test('PostgreSQL concurrent legacy-write serialization failures return stale409 and roll the publication back', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target), original = f.source()
  f.serializeFailure(true)
  await assert.rejects(f.service.mutateProductEditor(change(document, { title: 'Cannot overwrite concurrent legacy edit' })), error => error.status === 409 && error.code === 'PRODUCT_STALE')
  assert.deepEqual(f.source(), original); assert.equal(f.events().length, 0); f.db.close()
})

test('all-access staff preserve their live individual identity and a revoked grant is denied inside the transaction', async () => {
  const f = fixture()
  f.setSession({ email: 'staff@example.test', source: 'staff', staffId: 'staff_all', name: 'Old token name', staffRole: 'sales_agent', sessionVersion: 4 })
  const document = await f.service.getProductEditor(target)
  await f.service.mutateProductEditor(change(document, { title: 'Individual staff edit' }, 'save_draft'))
  assert.equal(f.events()[0].actor_id, 'staff_all'); assert.equal(f.events()[0].actor_name, 'Live Staff Name'); assert.equal(f.events()[0].actor_role, 'sales_agent')
  const latest = await f.service.getProductEditor(target)
  f.db.exec("UPDATE staff_members SET access_level='limited' WHERE id='staff_all'")
  await assert.rejects(f.service.mutateProductEditor(change(latest)), error => error.code === 'ACCESS_CHANGED')
  assert.equal(f.events().length, 1); f.db.close()
})

test('missing migration fails closed with a specific safe setup error and no source changes', async () => {
  const f = fixture(), source = f.source(); f.db.exec('DROP TABLE product_editor_drafts')
  await assert.rejects(f.service.getProductEditor(target), error => error.status === 503 && error.code === 'PRODUCT_STORAGE_UNAVAILABLE')
  assert.deepEqual(f.source(), source); f.db.close()
})

test('HTTP endpoint enforces origin and bounded JSON, returns private responses and revalidates public paths only after publication', async () => {
  const f = fixture(), document = await f.service.getProductEditor(target)
  assert.equal((await f.route.POST(request(change(document), 'https://untrusted.example.test'))).status, 403)
  assert.equal((await f.route.POST(request(' '.repeat(32769)))).status, 413)
  assert.equal((await f.route.POST(request('{bad'))).status, 400)
  const get = await f.route.GET(new Request('https://admin.example.test/api/admin/product-editor?kind=catalog&brand=mazda&slug=engine-one'))
  assert.equal(get.status, 200); assert.match(get.headers.get('cache-control'), /private, no-store/)
  const saved = await f.route.POST(request(change(document, { title: 'Draft HTTP' }, 'save_draft')))
  assert.equal(saved.status, 200); assert.equal(f.revalidated.some(([path]) => path.startsWith('/brands')), false)
  const savedDocument = (await saved.json()).document
  const published = await f.route.POST(request(change(savedDocument, { title: 'Published HTTP' })))
  assert.equal(published.status, 200); assert.ok(f.revalidated.some(([path]) => path === '/brands/mazda/engine-one')); assert.ok(f.revalidated.some(([path]) => path === '/feeds/google-shopping.xml'))
  f.db.close()
})


test('owner password revocation while awaiting the catalog lock prevents draft, publish and receipt replay', async () => {
  for (const intent of ['save_draft', 'publish', 'replay']) {
    const f = fixture(), document = await f.service.getProductEditor(target), input = change(document, { title: 'No revoked product write' }, intent === 'replay' ? 'save_draft' : intent)
    if (intent === 'replay') await f.service.mutateProductEditor(input)
    const before = f.source(), events = f.events().length, drafts = f.db.prepare('SELECT count(*) AS n FROM product_editor_drafts').get().n
    const pause = f.pauseCatalogLock(), pending = f.service.mutateProductEditor(input)
    await pause.reached
    f.db.exec('UPDATE admin_security_settings SET session_version=1 WHERE id=1')
    pause.release()
    await assert.rejects(pending, error => error.status === 401 && error.code === 'ACCESS_CHANGED')
    assert.deepEqual(f.source(), before); assert.equal(f.events().length, events); assert.equal(f.db.prepare('SELECT count(*) AS n FROM product_editor_drafts').get().n, drafts)
    assert.equal(f.db.prepare('SELECT session_version FROM admin_security_settings').get().session_version, 1, 'external revocation is not rolled back')
    const lockAt = f.calls.findLastIndex(call => call.sql.includes('pg_advisory_xact_lock'))
    const actorAt = f.calls.findLastIndex(call => call.sql === 'SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')
    assert.ok(actorAt > lockAt); assert.equal(f.calls[actorAt].source, 'client')
    f.db.close()
  }
})

test('All-access staff credential, role, status and grant revocations win while awaiting the catalog lock', async () => {
  for (const mutation of ["UPDATE staff_credentials SET session_version=5 WHERE staff_id='staff_all'", "UPDATE staff_members SET role='support_team' WHERE id='staff_all'", "UPDATE staff_members SET status='inactive' WHERE id='staff_all'", "UPDATE staff_members SET access_level='limited' WHERE id='staff_all'"]) {
    const f = fixture(); f.setSession({ email: 'staff@example.test', source: 'staff', staffId: 'staff_all', name: 'Old token name', staffRole: 'sales_agent', sessionVersion: 4 })
    const document = await f.service.getProductEditor(target), before = f.source(), pause = f.pauseCatalogLock()
    const pending = f.service.mutateProductEditor(change(document, { title: 'Must remain unchanged' }, 'save_draft'))
    await pause.reached; f.db.exec(mutation); pause.release()
    await assert.rejects(pending, error => error.status === 401 && error.code === 'ACCESS_CHANGED')
    assert.deepEqual(f.source(), before); assert.equal(f.events().length, 0)
    const lockAt = f.calls.findIndex(call => call.sql.includes('pg_advisory_xact_lock'))
    const actorAt = f.calls.findIndex(call => call.sql.includes('JOIN public.staff_credentials'))
    assert.ok(actorAt > lockAt); assert.equal(f.calls[actorAt].source, 'client'); assert.match(f.calls[actorAt].sql, /FOR SHARE OF s,c/)
    f.db.close()
  }
})

test('missing credential version fails closed and the production adapter captures verified individual staff metadata before mutation', async () => {
  const f = fixture(); f.setSession({ email: owner.email, source: 'owner' })
  await assert.rejects(f.service.getProductEditor(target), error => error.status === 401)
  assert.equal(f.calls.length, 0)
  f.setSession({ email: 'staff@example.test', source: 'staff', staffId: 'staff_all', name: 'Token Name', staffRole: 'sales_agent' })
  f.setVerifiedStaff({ id: 'staff_all', email: 'staff@example.test', name: 'Verified Staff', role: 'sales_agent', accessLevel: 'all', sessionVersion: 4 })
  const document = await f.defaultService.getProductEditor(target)
  await f.defaultService.mutateProductEditor(change(document, { title: 'Captured version draft' }, 'save_draft'))
  assert.equal(f.events()[0].actor_name, 'Live Staff Name'); assert.equal(f.events()[0].actor_id, 'staff_all')
  f.setVerifiedStaff({ id: 'someone_else', email: 'staff@example.test', role: 'sales_agent', accessLevel: 'all', sessionVersion: 4 })
  await assert.rejects(f.defaultService.getProductEditor(target), error => error.status === 401)
  f.db.close()
})
