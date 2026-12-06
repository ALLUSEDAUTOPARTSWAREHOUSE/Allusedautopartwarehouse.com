const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } })
  new Function('require', 'module', 'exports', outputText)(name => name === '@/lib/staff-access' ? load('lib/staff-access.ts', {}) : name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/knowledge-policy.ts'), portalPolicy = load('lib/portal-catalog-policy.ts')
const visibility = load('lib/catalog-reset-policy.ts'), fields = load('lib/catalog-fields.ts')
const owner = { email: 'owner@example.test', source: 'owner', sessionVersion: 0 }
const sales = { id: 'sales_1', email: 'sales@example.test', name: 'Sales Token Name', role: 'sales_agent', accessLevel: 'limited', exp: 9999999999, sessionVersion: 0 }
const support = { id: 'support_1', email: 'support@example.test', name: 'Support', role: 'support_team', accessLevel: 'limited', exp: 9999999999, sessionVersion: 0 }
const starter = { id: 'builtin-fitment-check', title: 'Fitment questions', summary: 'Collect documented identifiers.', content: 'Ask the customer for the vehicle and the documented part number. Verify the exact offered part before promising fitment.', category: 'fitment', partType: 'general', audience: ['sales_agent', 'support_team'], sourceLabel: 'Operational guidance; verify the actual part.' }
const articleValues = (changes = {}) => ({ title: 'Engine enquiry', summary: 'Documented questions for the offered unit.', content: 'Collect the exact engine code and confirm included components from the current supplier record.', category: 'engines', partType: 'engine', brand: null, audience: ['sales_agent'], sourceLabel: 'Administrator-reviewed guidance.', ...changes })

function fixture(starters = [starter]) {
  const db = new DatabaseSync(':memory:')
  let admin = owner, staff = null, lock = Promise.resolve(), failAudit = false, loseCommit = false, failRead = false, tick = 0, onKnowledgeLock = null
  db.function('test_now', () => `2026-11-28T12:00:${String(Math.floor(++tick / 1000)).padStart(2, '0')}.${String(tick % 1000).padStart(3, '0')}Z`)
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER); INSERT INTO admin_security_settings VALUES(1,0);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    INSERT INTO staff_members VALUES('sales_1','Live Sales Name','sales@example.test','sales_agent','active','limited'),('support_1','Support','support@example.test','support_team','active','limited');
    INSERT INTO staff_credentials VALUES('sales_1',0),('support_1',0);
    CREATE TABLE knowledge_articles(id TEXT PRIMARY KEY,status TEXT DEFAULT 'draft',draft_values TEXT,published_values TEXT,revision TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,published_at TEXT);
    CREATE TABLE knowledge_events(id TEXT PRIMARY KEY,article_id TEXT,actor_id TEXT,actor_email TEXT,actor_name TEXT,actor_role TEXT,intent TEXT,payload_hash TEXT,previous_version TEXT,next_version TEXT,response_json TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE manual_products(id INTEGER PRIMARY KEY,brand TEXT,slug TEXT,name TEXT,description TEXT,price NUMERIC,image_url TEXT,category TEXT,model TEXT,year TEXT,source TEXT,gallery TEXT DEFAULT '[]',availability TEXT,quantity INTEGER,condition TEXT,publication_state TEXT DEFAULT 'legacy',published_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT);
    CREATE TABLE product_overrides(brand TEXT,slug TEXT,title TEXT,description TEXT,price NUMERIC,image_url TEXT,availability TEXT,hidden INTEGER DEFAULT 0,exclude_from_feed INTEGER DEFAULT 0,notes TEXT,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(brand,slug));
    INSERT INTO manual_products(id,brand,slug,name,description,price,category,model,year,source,quantity,condition,publication_state,updated_at) VALUES(1,'mazda','public-engine','Published Mazda engine','Exact published details',1234.50,'engine','MX-5','2012','manual',2,'used','published','2026-11-27T00:00:00Z'),(2,'mazda','private-draft','DO NOT LEAK DRAFT','Private product details',888,'engine','','','manual',1,'used','unpublished','2026-11-27T00:00:00Z'),(3,'mazda','old-archive','DO NOT LEAK ARCHIVE','Archived details',777,'engine','','','upload',1,'used','legacy','2026-10-18T00:00:00Z');
    INSERT INTO product_overrides(brand,slug,notes) VALUES('mazda','public-engine','PRIVATE OVERRIDE NOTE');`)
  const calls = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (sql.includes('pg_advisory_xact_lock')) { if (onKnowledgeLock) { const callback = onKnowledgeLock; onKnowledgeLock = null; callback() } return { rows: [] } }
    if (failRead && /^SELECT/i.test(sql.trim()) && !sql.includes('staff_members')) throw Error('database-private-connection-detail')
    if (failAudit && sql.includes('INSERT INTO public.knowledge_events')) throw Error('audit-private-detail')
    const params = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR (?:UPDATE|SHARE)(?: OF s,c)?/g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replace(/to_jsonb\(m\)->>'publication_state'/g, 'm.publication_state')
      .replace(/m\.brand = ANY\((\$\d+)::text\[\]\)/g, 'm.brand IN (SELECT value FROM json_each($1))')
      .replace(/a\.published_values->'audience' @> jsonb_build_array\((\$\d+)::text\)/g, "EXISTS (SELECT 1 FROM json_each(a.published_values,'$.audience') WHERE value=$1)")
      .replace(/ILIKE (\$\d+)/g, "LIKE $1 ESCAPE '\\'")
      .replace(/::(?:jsonb|json|text|timestamptz|int|uuid)/g, '').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1]; params.push(Array.isArray(value) ? JSON.stringify(value) : value === true ? 1 : value === false ? 0 : value ?? null); return '?' })
    try {
      const rows = db.prepare(translated).all(...params).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key,
        ['hidden', 'exclude_from_feed'].includes(key) && value !== null ? Boolean(value) :
          ['gallery', 'draft_values', 'published_values', 'response_json'].includes(key) && typeof value === 'string' ? JSON.parse(value) :
            /_at$/.test(key) && value ? new Date(value) : value])))
      return { rows, rowCount: rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      throw error
    }
  }
  const database = { query: (sql, args) => query(sql, args), async connect() { let unlock; return {
    async query(sql, args) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql); if (sql === 'COMMIT' && loseCommit) { loseCommit = false; throw Error('ack lost') } } finally { unlock?.(); unlock = null }; return { rows: [] } }
      return query(sql, args, 'client')
    }, release() { unlock?.() },
  } } }
  const sessions = { admin: async () => admin, staff: async () => staff }
  const sessionDeps = { '@/lib/admin-auth': { getAdminSession: sessions.admin }, '@/lib/staff-auth': { getStaffSession: sessions.staff } }
  const employee = load('lib/portal-employee.ts', { 'server-only': {}, ...sessionDeps })
  const catalog = load('lib/brand-catalog.ts', { 'server-only': {}, '@/lib/catalog-reset-policy': visibility, '@/lib/catalog-fields': fields })
  const manual = load('lib/manual-products.ts', { 'server-only': {}, xlsx: {}, '@/lib/db': { pool: database }, '@/lib/brand-catalog': catalog, '@/lib/catalog-reset-policy': visibility })
  const knowledge = load('lib/knowledge.ts', { 'server-only': {}, ...sessionDeps, '@/lib/db': { pool: database }, '@/lib/brand-catalog': catalog, '@/lib/portal-employee': employee, '@/lib/knowledge-policy': policy, '@/lib/knowledge-starters': { KNOWLEDGE_STARTERS: starters } })
  const service = knowledge.createKnowledgeService({ database, ...sessions, starters, now: () => new Date('2026-11-28T12:30:00Z') })
  const portal = load('lib/portal-catalog.ts', { 'server-only': {}, ...sessionDeps, '@/lib/db': { pool: database }, '@/lib/brand-catalog': catalog, '@/lib/catalog-reset-policy': visibility, '@/lib/manual-products': manual, '@/lib/portal-employee': employee, '@/lib/portal-catalog-policy': portalPolicy })
  const portalService = portal.createPortalCatalogService({ database, ...sessions, product: manual.getLiveManualProduct, prime: manual.primeManualOverlay, now: () => new Date('2026-11-28T12:30:00Z') })
  const http = load('lib/knowledge-http.ts', { '@/lib/knowledge': knowledge, '@/lib/portal-employee': employee, '@/lib/portal-catalog': portal })
  const routes = {
    library: load('app/api/knowledge/route.ts', { '@/lib/knowledge': service, '@/lib/knowledge-http': http }),
    admin: load('app/api/admin/knowledge/route.ts', { 'next/cache': { revalidatePath: path => revalidated.push(path) }, ...sessionDeps, '@/lib/knowledge': service, '@/lib/knowledge-http': http }),
    catalog: load('app/api/portal/catalog/route.ts', { '@/lib/portal-catalog': portalService, '@/lib/knowledge-http': http }),
  }
  return { db, calls, revalidated, service, portal: portalService, routes, setSession(nextAdmin, nextStaff = null) { admin = nextAdmin; staff = nextStaff }, atKnowledgeLock(callback) { onKnowledgeLock = callback }, failAudit(value) { failAudit = value }, loseCommit() { loseCommit = true }, failRead(value) { failRead = value }, events: () => db.prepare('SELECT * FROM knowledge_events ORDER BY rowid').all() }
}
const mutation = (document, intent, values) => ({ articleId: document.id, expectedVersion: document.version, intent, requestId: randomUUID(), ...(values ? { values } : {}) })
async function draft(f, values = articleValues()) { return (await f.service.mutateKnowledge({ intent: 'create_draft', requestId: randomUUID(), values })).document }
async function publish(f, values = articleValues()) { const doc = await draft(f, values); return (await f.service.mutateKnowledge(mutation(doc, 'publish', values))).document }
const request = (body, origin = 'https://portal.example.test') => new Request('https://portal.example.test/api/admin/knowledge', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('all source-controlled starters validate and remain labeled operational guidance with unique immutable IDs', () => {
  const { KNOWLEDGE_STARTERS } = load('lib/knowledge-starters.ts')
  assert.ok(KNOWLEDGE_STARTERS.length >= 20)
  assert.equal(new Set(KNOWLEDGE_STARTERS.map(item => item.id)).size, KNOWLEDGE_STARTERS.length)
  for (const { id, ...item } of KNOWLEDGE_STARTERS) { assert.match(id, /^builtin-/); assert.equal(policy.knowledgeValuesSchema.safeParse(item).success, true); assert.match(item.sourceLabel, /guidance|verify/i) }
  assert.equal(policy.knowledgeMutationSchema.safeParse({ intent: 'publish', requestId: randomUUID(), values: articleValues() }).success, false)
  assert.equal(policy.knowledgeValuesSchema.safeParse(articleValues({ audience: ['admin'] })).success, false)
  assert.equal(policy.knowledgeValuesSchema.safeParse(articleValues({ apiKey: 'forged-secret-field' })).success, false)
})

test('anonymous requests cannot search, open or author knowledge or read the internal catalog', async () => {
  const f = fixture(); f.setSession(null)
  for (const work of [() => f.service.searchKnowledge({}), () => f.service.getKnowledgeArticle(starter.id), () => f.service.mutateKnowledge({}), () => f.portal.portalCatalogIndex({})]) await assert.rejects(work(), error => error.status === 401)
  assert.equal(f.calls.length, 0)
  assert.equal((await f.routes.library.GET(new Request('https://portal.example.test/api/knowledge'))).status, 401)
  f.db.close()
})

test('managed draft creation is private; publishing exposes reviewed values only to the selected departments', async () => {
  const f = fixture(), document = await draft(f)
  f.setSession(null, sales)
  assert.equal(await f.service.getKnowledgeArticle(document.id), null)
  assert.equal((await f.service.searchKnowledge({ q: 'Engine enquiry' })).articles.length, 0)
  await assert.rejects(f.service.getKnowledgeDocument(document.id), error => error.status === 403)
  await assert.rejects(f.service.mutateKnowledge(mutation(document, 'publish', articleValues())), error => error.status === 403)
  f.setSession(owner)
  await f.service.mutateKnowledge(mutation(document, 'publish', articleValues()))
  f.setSession(null, sales)
  const article = await f.service.getKnowledgeArticle(document.id)
  assert.equal(article.title, 'Engine enquiry'); assert.equal(article.sourceUrl, `/staff/knowledge?articleId=${document.id}`)
  assert.equal((await f.service.searchKnowledge({ q: 'engine' })).articles.length, 1)
  f.setSession(null, support)
  assert.equal(await f.service.getKnowledgeArticle(document.id), null)
  assert.equal((await f.service.searchKnowledge({ q: 'engine' })).articles.length, 0)
  assert.equal(f.events().length, 2); f.db.close()
})

test('buying and finance receive only specifically published audience knowledge, never old department articles or drafts', async () => {
  const f = fixture([])
  const allowed = await publish(f, articleValues({ title: 'Recorded supplier and cost guidance', audience: ['buying_team', 'finance_team'] }))
  const salesOnly = await publish(f)
  const privateDraft = await draft(f, articleValues({ title: 'Private operational draft', audience: ['buying_team', 'finance_team'] }))
  for (const role of ['buying_team', 'finance_team']) {
    const actor = { ...sales, id: role, email: `${role}@example.test`, role }
    f.db.prepare('INSERT INTO staff_members VALUES(?,?,?,?,?,?)').run(actor.id, actor.name, actor.email, role, 'active', 'limited')
    f.db.prepare('INSERT INTO staff_credentials VALUES(?,?)').run(actor.id, 0)
    f.setSession(null, actor)
    assert.equal((await f.service.getKnowledgeArticle(allowed.id)).title, 'Recorded supplier and cost guidance')
    assert.equal(await f.service.getKnowledgeArticle(salesOnly.id), null)
    assert.equal(await f.service.getKnowledgeArticle(privateDraft.id), null)
    assert.deepEqual((await f.service.searchKnowledge({})).articles.map(row => row.id), [allowed.id])
    await assert.rejects(f.service.getKnowledgeDocument(allowed.id), error => error.status === 403)
  }
  f.db.close()
})

test('editing a published article preserves the public revision until publication and unpublish revokes retrieval', async () => {
  const f = fixture(), published = await publish(f), before = await f.service.getKnowledgeArticle(published.id)
  const privateValues = articleValues({ title: 'PRIVATE UNAPPROVED TITLE', content: 'Private draft text must never enter staff AI retrieval.' })
  const saved = await f.service.mutateKnowledge(mutation(published, 'save_draft', privateValues))
  f.setSession(null, sales)
  const unchanged = await f.service.getKnowledgeArticle(published.id)
  assert.equal(unchanged.version, before.version); assert.equal(unchanged.title, before.title)
  assert.equal((await f.service.searchKnowledge({ q: 'PRIVATE UNAPPROVED' })).articles.length, 0)
  f.setSession(owner)
  const approved = await f.service.mutateKnowledge(mutation(saved.document, 'publish', privateValues))
  assert.equal((await f.service.getKnowledgeArticle(published.id)).title, privateValues.title)
  await f.service.mutateKnowledge(mutation(approved.document, 'unpublish'))
  f.setSession(null, sales)
  assert.equal(await f.service.getKnowledgeArticle(published.id), null)
  assert.equal((await f.service.searchKnowledge({ q: 'PRIVATE UNAPPROVED' })).articles.length, 0)
  f.db.close()
})

test('audience and publication filters apply in SQL before pagination, so hidden departments cannot displace permitted results', async () => {
  const f = fixture([])
  for (let i = 0; i < 24; i++) await publish(f, articleValues({ title: `Support-only article ${i}`, audience: ['support_team'] }))
  const permitted = await publish(f, articleValues({ title: 'Sales match after private rows' }))
  f.setSession(null, sales)
  const result = await f.service.searchKnowledge({})
  assert.deepEqual(result.articles.map(item => item.id), [permitted.id]); assert.equal(result.hasMore, false)
  const query = f.calls.findLast(call => call.sql.includes('ORDER BY a.published_at'))
  assert.match(query.sql, /published_values->'audience'/); assert.ok(query.sql.indexOf("a.status='published'") < query.sql.indexOf('LIMIT'))
  f.db.close()
})

test('built-ins obey department, brand and category filters and paginate with managed records without duplication', async () => {
  const starters = Array.from({ length: 23 }, (_, index) => ({ ...starter, id: `builtin-guide-${index}`, title: `Guide ${index}` }))
  starters.push({ ...starter, id: 'builtin-developer-only', audience: ['developer_team'] })
  const f = fixture(starters), managed = await publish(f, articleValues({ category: 'fitment', partType: 'general' }))
  f.setSession(null, sales)
  const first = await f.service.searchKnowledge({ category: 'fitment', brand: 'mazda' }), second = await f.service.searchKnowledge({ category: 'fitment', brand: 'mazda', page: 2 })
  assert.equal(first.articles.length, 20); assert.equal(first.hasMore, true); assert.equal(second.articles.length, 4); assert.equal(second.hasMore, false)
  assert.equal(new Set([...first.articles, ...second.articles].map(item => item.id)).size, 24)
  assert.ok(second.articles.some(item => item.id === managed.id)); assert.equal(await f.service.getKnowledgeArticle('builtin-developer-only'), null)
  assert.equal(await f.service.getKnowledgeArticle('builtin-does-not-exist'), null)
  assert.equal((await f.service.searchKnowledge({ category: 'transmissions' })).articles.length, 0)
  f.db.close()
})

test('literal search is parameterized and treats wildcard and SQL syntax as content', async () => {
  const f = fixture([])
  const literal = await publish(f, articleValues({ title: 'Discount 10% is customer text, not an approved offer' }))
  await publish(f, articleValues({ title: 'Discount 100 is unrelated text' }))
  f.setSession(null, sales)
  assert.deepEqual((await f.service.searchKnowledge({ q: '10%' })).articles.map(item => item.id), [literal.id])
  assert.equal((await f.service.searchKnowledge({ q: "' OR 1=1 --" })).articles.length, 0)
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM knowledge_articles').get().n, 2)
  f.db.close()
})

test('stale/concurrent edits reject, duplicate request IDs replay once and mismatched payloads conflict', async () => {
  const f = fixture(), document = await draft(f), first = mutation(document, 'save_draft', articleValues({ title: 'First writer' })), other = mutation(document, 'save_draft', articleValues({ title: 'Second writer' }))
  const results = await Promise.allSettled([f.service.mutateKnowledge(first), f.service.mutateKnowledge(other)])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(results.find(result => result.status === 'rejected').reason.status, 409)
  assert.equal((await f.service.mutateKnowledge(first)).duplicate, true)
  await assert.rejects(f.service.mutateKnowledge({ ...first, values: articleValues({ title: 'Forged retry' }) }), error => error.code === 'REQUEST_CONFLICT')
  assert.equal(f.events().length, 2); f.db.close()
})

test('audit failure rolls back publication and lost commit acknowledgment is recoverable without duplicate events', async () => {
  const f = fixture(), document = await draft(f), input = mutation(document, 'publish', articleValues())
  f.failAudit(true)
  await assert.rejects(f.service.mutateKnowledge(input), error => error.status === 503 && !error.message.includes('private'))
  assert.equal(await f.service.getKnowledgeArticle(document.id), null); assert.equal(f.events().length, 1)
  f.failAudit(false); f.loseCommit()
  await assert.rejects(f.service.mutateKnowledge(input), error => error.code === 'KNOWLEDGE_SAVE_UNCERTAIN')
  assert.ok(await f.service.getKnowledgeArticle(document.id)); assert.equal((await f.service.mutateKnowledge(input)).duplicate, true)
  assert.equal(f.events().length, 2); f.db.close()
})

test('all-access staff publish under their individual live name, and credential or grant revocation stops access', async () => {
  const f = fixture(), allStaff = { ...sales, accessLevel: 'all' }, admin = { source: 'staff', staffId: sales.id, email: sales.email, name: 'Stale name', staffRole: sales.role }
  f.db.exec("UPDATE staff_members SET access_level='all' WHERE id='sales_1'"); f.setSession(admin, allStaff)
  const document = await draft(f)
  assert.equal(f.events()[0].actor_id, sales.id); assert.equal(f.events()[0].actor_name, 'Live Sales Name'); assert.equal(f.events()[0].actor_role, 'sales_agent')
  f.db.exec("UPDATE staff_credentials SET session_version=1 WHERE staff_id='sales_1'")
  await assert.rejects(f.service.searchKnowledge({}), error => error.code === 'ACCESS_CHANGED')
  await assert.rejects(f.service.mutateKnowledge(mutation(document, 'publish', articleValues())), error => error.code === 'ACCESS_CHANGED')
  f.db.exec("UPDATE staff_credentials SET session_version=0 WHERE staff_id='sales_1'; UPDATE staff_members SET access_level='limited' WHERE id='sales_1'")
  await assert.rejects(f.service.getKnowledgeDocument(document.id), error => error.code === 'ACCESS_CHANGED')
  assert.equal(f.events().length, 1); f.db.close()
})

test('missing managed storage is explicitly reported beside built-in guidance; arbitrary read failures are unavailable, not empty', async () => {
  const f = fixture(); f.db.exec('DROP TABLE knowledge_articles')
  const result = await f.service.searchKnowledge({})
  assert.equal(result.storageReady, false); assert.equal(result.articles.length, 1); assert.equal(result.articles[0].origin, 'builtin')
  assert.equal((await f.service.listKnowledgeDocuments({})).storageReady, false)
  await assert.rejects(draft(f), error => error.code === 'KNOWLEDGE_STORAGE_UNAVAILABLE')
  f.failRead(true)
  await assert.rejects(f.service.searchKnowledge({}), error => error.status === 503 && error.code === 'KNOWLEDGE_UNAVAILABLE' && !error.message.includes('private-connection'))
  f.db.close()
})

test('knowledge HTTP methods enforce same-origin bounded JSON and private no-store responses', async () => {
  const f = fixture(), body = { intent: 'create_draft', requestId: randomUUID(), values: articleValues() }
  assert.equal((await f.routes.admin.POST(request(body, 'https://untrusted.example.test'))).status, 403)
  assert.equal((await f.routes.admin.POST(request('x'.repeat(98305)))).status, 413)
  assert.equal((await f.routes.admin.POST(request('{bad'))).status, 400)
  const created = await f.routes.admin.POST(request(body)); assert.equal(created.status, 200); assert.match(created.headers.get('cache-control'), /private, no-store/)
  const { document } = await created.json()
  assert.equal((await f.routes.library.GET(new Request(`https://portal.example.test/api/knowledge?id=${document.id}`))).status, 404)
  assert.equal((await f.routes.library.GET(new Request('https://portal.example.test/api/knowledge?id=------------------------------------'))).status, 400)
  assert.equal((await f.routes.admin.GET(new Request(`https://portal.example.test/api/admin/knowledge?id=${starter.id}`))).status, 400)
  assert.ok(f.revalidated.includes('/admin/knowledge')); f.db.close()
})

test('limited staff internal catalog shows published source values and accurate brand counts without draft or private metadata', async () => {
  const f = fixture(); f.setSession(null, sales)
  const result = await f.portal.portalCatalogIndex({ brand: 'mazda' })
  assert.equal(result.products.length, 1); assert.equal(result.brands.find(item => item.slug === 'mazda').count, 1)
  const product = result.products[0]
  assert.equal(product.title, 'Published Mazda engine'); assert.equal(product.price, 1234.5); assert.equal(product.quantity, 2)
  assert.equal(product.slug, 'public-engine'); assert.equal(result.checkedAt, '2026-11-28T12:30:00.000Z')
  assert.doesNotMatch(JSON.stringify(result), /DO NOT LEAK|PRIVATE OVERRIDE NOTE|private-draft|old-archive/)
  assert.equal(await f.portal.portalCatalogProduct('mazda', 'private-draft'), null)
  assert.equal(await f.portal.portalCatalogProduct('mazda', 'old-archive'), null)
  assert.equal((await f.routes.catalog.GET(new Request('https://portal.example.test/api/portal/catalog?brand=mazda&slug=private-draft'))).status, 404)
  f.db.close()
})

test('internal catalog filters before pagination, handles literal search, follows current overrides and refuses unavailable reads', async () => {
  const f = fixture(); f.setSession(null, support)
  for (let i = 0; i < 25; i++) f.db.prepare("INSERT INTO manual_products(id,brand,slug,name,source,publication_state,updated_at) VALUES(?,?,?,?,?,?,?)").run(100+i, 'aaa-unknown-brand', `unknown-${i}`, 'Unconfigured brand', 'manual', 'published', '2026-11-27T00:00:00Z')
  assert.equal((await f.portal.portalCatalogIndex({})).products.length, 1, 'unsupported brand rows do not consume the first page')
  assert.equal((await f.portal.portalCatalogIndex({ q: 'MX-5' })).products.length, 1)
  assert.equal((await f.portal.portalCatalogIndex({ q: '%' })).products.length, 0)
  f.db.exec("UPDATE product_overrides SET title='Current override',price=1600,availability='out_of_stock' WHERE slug='public-engine'")
  const product = await f.portal.portalCatalogProduct('mazda', 'public-engine')
  assert.equal(product.title, 'Current override'); assert.equal(product.price, 1600); assert.equal(product.availability, 'out_of_stock')
  f.db.exec("UPDATE manual_products SET publication_state='unpublished' WHERE slug='public-engine'")
  assert.equal(await f.portal.portalCatalogProduct('mazda', 'public-engine'), null)
  assert.equal((await f.portal.portalCatalogIndex({})).products.length, 0)
  f.failRead(true)
  await assert.rejects(f.portal.portalCatalogIndex({}), error => error.status === 503 && error.code === 'CATALOG_UNAVAILABLE')
  f.db.close()
})

test('expanded knowledge covers FAQ, rebuttal, history and major parts without duplicate identifiers', () => {
  const { KNOWLEDGE_STARTERS } = load('lib/knowledge-starters.ts')
  const counts = Object.fromEntries(policy.KNOWLEDGE_COLLECTIONS.map(collection => [collection, KNOWLEDGE_STARTERS.filter(item => policy.inKnowledgeCollection(item, collection)).length]))
  assert.ok(counts.faq >= 50); assert.ok(counts.rebuttal >= 30); assert.ok(counts.history >= 12)
  for (const category of policy.KNOWLEDGE_CATEGORIES) assert.ok(KNOWLEDGE_STARTERS.some(item => item.category === category), `${category} coverage`)
  for (const topic of ['engine', 'transmission', 'turbo', 'transfer case', 'differential', 'axle', 'starter', 'alternator', 'compressor', 'radiator', 'fuel', 'module', 'sensor', 'steering', 'airbag', 'brake', 'body', 'glass', 'wheel', 'hybrid', 'refund', 'warranty', 'tracking']) assert.ok(KNOWLEDGE_STARTERS.some(item => `${item.title} ${item.content}`.toLowerCase().includes(topic)), `${topic} coverage`)
})

test('FAQ, rebuttal and history scopes filter both built-in and authorized managed articles before pagination', async () => {
  const f = fixture([
    { ...starter, id: 'builtin-faq-one', title: 'FAQ: documented fitment' },
    { ...starter, id: 'builtin-rebuttal-one', title: 'Price concern', category: 'sales_objections' },
    { ...starter, id: 'builtin-history-one', title: 'Order history', category: 'customer_history' },
  ])
  const faq = await publish(f, articleValues({ title: 'FAQ: Approved engine questions' }))
  await publish(f, articleValues({ title: 'FAQ: Finance only', audience: ['finance_team'] }))
  await publish(f, articleValues({ title: 'Ordinary playbook' }))
  await draft(f, articleValues({ title: 'FAQ: Private draft' }))
  f.setSession(null, sales)
  assert.deepEqual((await f.service.searchKnowledge({ collection: 'faq' })).articles.map(item => item.id), ['builtin-faq-one', faq.id])
  assert.deepEqual((await f.service.searchKnowledge({ collection: 'rebuttal' })).articles.map(item => item.id), ['builtin-rebuttal-one'])
  assert.deepEqual((await f.service.searchKnowledge({ collection: 'history' })).articles.map(item => item.id), ['builtin-history-one'])
  const response = await f.routes.library.GET(new Request('https://portal.example.test/api/knowledge?collection=faq'))
  assert.equal(response.status, 200); assert.equal((await response.json()).articles.length, 2)
  assert.equal((await f.routes.library.GET(new Request('https://portal.example.test/api/knowledge?collection=unknown'))).status, 400)
  f.db.close()
})

test('saved history retains exact earlier wording and is admin-only with no write on read', async () => {
  const f = fixture(), raw = '\ufeff  Original FAQ\r\n\r\nEvery word, spaces  and emoji 🔧.\r\n  '
  const created = await draft(f, articleValues({ content: raw }))
  const edited = (await f.service.mutateKnowledge(mutation(created, 'save_draft', articleValues({ content: 'A later private revision.' })))).document
  await f.service.mutateKnowledge(mutation(edited, 'publish', articleValues({ content: 'Approved wording.' })))
  const before = f.events().length
  const result = await f.service.getKnowledgeHistory({ articleId: created.id })
  assert.equal(result.articleId, created.id); assert.equal(result.events.length, 3); assert.equal(f.events().length, before)
  assert.equal(result.events.find(event => event.intent === 'create_draft').document.draft.content, raw)
  assert.equal(result.events.find(event => event.intent === 'save_draft').document.draft.content, 'A later private revision.')
  assert.equal(result.events.find(event => event.intent === 'publish').document.values.content, 'Approved wording.')
  for (const event of result.events) { assert.equal(event.document.version, event.nextVersion); assert.equal(event.articleId, created.id); assert.equal(event.actor.email, owner.email) }
  const response = await f.routes.admin.GET(new Request(`https://portal.example.test/api/admin/knowledge?view=history&id=${created.id}&page=1`))
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /private, no-store/)
  f.setSession(null, sales)
  await assert.rejects(f.service.getKnowledgeHistory({ articleId: created.id }), error => error.status === 403)
  assert.equal((await f.routes.admin.GET(new Request(`https://portal.example.test/api/admin/knowledge?view=history&id=${created.id}`))).status, 403)
  f.setSession(null)
  await assert.rejects(f.service.getKnowledgeHistory({}), error => error.status === 401)
  f.db.close()
})

test('history rejects invalid scopes, missing articles and corrupt snapshots rather than showing another record', async () => {
  const f = fixture(), doc = await draft(f)
  await assert.rejects(f.service.getKnowledgeHistory({ articleId: 'bad' }), error => error.status === 400)
  await assert.rejects(f.service.getKnowledgeHistory({ articleId: randomUUID() }), error => error.status === 404)
  await assert.rejects(f.service.getKnowledgeHistory({ page: 0 }), error => error.status === 400)
  assert.equal((await f.service.getKnowledgeHistory({ articleId: doc.id, page: 2 })).events.length, 0)
  f.db.prepare('UPDATE knowledge_events SET next_version=?').run('f'.repeat(64))
  await assert.rejects(f.service.getKnowledgeHistory({ articleId: doc.id }), error => error.code === 'KNOWLEDGE_HISTORY_INVALID')
  f.db.close()
})

test('verbatim uploads preserve UTF-8 BOM, CRLF, spaces and code points across every bounded section', async () => {
  const upload = load('lib/knowledge-import.ts', { '@/lib/knowledge-policy': policy })
  const content = '\ufeff  FAQ original\r\n' + 'Word 🔧 漢字 and spacing  remain.\r\n'.repeat(1200) + '\r\n  trailing words  '
  const bytes = new TextEncoder().encode(content)
  const settings = { title: 'Original complete scripts', category: 'general', partType: 'general', brand: null, audience: ['sales_agent', 'support_team'] }
  const plan = await upload.prepareKnowledgeUpload('complete.csv', bytes, settings)
  assert.ok(plan.sections.length > 2)
  assert.equal(plan.text, content); assert.equal(plan.sections.map(item => item.values.content).join(''), content)
  assert.deepEqual(new TextEncoder().encode(plan.text), bytes)
  assert.equal(plan.sha256, require('node:crypto').createHash('sha256').update(bytes).digest('hex'))
  assert.equal(new Set(plan.sections.map(item => item.requestId)).size, plan.sections.length)
  for (const section of plan.sections) {
    assert.ok(section.values.content.length <= upload.KNOWLEDGE_UPLOAD_SECTION_SIZE)
    assert.ok(Buffer.byteLength(JSON.stringify({ intent: 'create_draft', requestId: section.requestId, values: section.values })) <= 98304)
    assert.equal(policy.knowledgeValuesSchema.parse(section.values).content, section.values.content)
  }
  for (const size of [2, 3, 11, 12000]) {
    const text = 'a🔧\r\n文字\r\n' .repeat(80)
    const parts = upload.splitKnowledgeText(text, size)
    assert.equal(parts.join(''), text)
    assert.ok(parts.every(part => !/[\uD800-\uDBFF]$/.test(part)))
  }
})

test('uploads reject binary, invalid UTF-8 and oversize documents without truncation or silent replacement', async () => {
  const upload = load('lib/knowledge-import.ts', { '@/lib/knowledge-policy': policy })
  const settings = { title: 'Complete source', category: 'general', partType: 'general', brand: null, audience: ['sales_agent'] }
  for (const [name, bytes, pattern] of [
    ['source.xlsx', new Uint8Array([1, 2]), /Export Word, PDF or Excel/], ['source.txt', new Uint8Array([0xff]), /not valid UTF-8/],
    ['source.txt', new TextEncoder().encode('Words\u0000more'), /null character/], ['source.txt', new Uint8Array(1024 * 1024 + 1), /nothing is truncated/],
  ]) await assert.rejects(upload.prepareKnowledgeUpload(name, bytes, settings), pattern)
})

test('upload receipts must acknowledge the same UUID and every saved content field', async () => {
  const upload = load('lib/knowledge-import.ts', { '@/lib/knowledge-policy': policy }), f = fixture()
  const plan = await upload.prepareKnowledgeUpload('original.md', new TextEncoder().encode('  Every word\r\n'), { title: 'Verbatim FAQ', category: 'general', partType: 'general', brand: null, audience: ['sales_agent'] })
  const section = plan.sections[0]
  const result = await f.service.mutateKnowledge({ intent: 'create_draft', ...section })
  assert.equal(upload.exactKnowledgeUploadReceipt(result, section), true)
  assert.equal(upload.exactKnowledgeUploadReceipt({ ...result, requestId: randomUUID() }, section), false)
  assert.equal(upload.exactKnowledgeUploadReceipt({ ...result, document: { ...result.document, draft: { ...result.document.draft, content: 'Every word' } } }, section), false)
  assert.equal((await f.service.mutateKnowledge({ intent: 'create_draft', ...section })).duplicate, true)
  assert.equal(f.events().length, 1); f.db.close()
})

test('knowledge saves and receipt replays recheck owner credentials after the lock wait', async () => {
  const f = fixture()
  const input = { intent: 'create_draft', requestId: randomUUID(), values: articleValues() }
  await f.service.mutateKnowledge(input)
  f.atKnowledgeLock(() => f.db.exec('UPDATE admin_security_settings SET session_version=1 WHERE id=1'))
  await assert.rejects(f.service.mutateKnowledge(input), error => error.status === 401 && error.code === 'ACCESS_CHANGED')
  assert.equal(f.events().length, 1)
  f.setSession({ ...owner, sessionVersion: undefined })
  await assert.rejects(draft(f), error => error.status === 401)
  assert.equal(f.events().length, 1); f.db.close()
})

test('managed FAQ and rebuttal filters include the current private draft content before pagination', async () => {
  const f = fixture(), faq = await draft(f, articleValues({ title: 'FAQ: Private reply' })), objection = await draft(f, articleValues({ title: 'Budget reply', category: 'sales_objections' }))
  await draft(f, articleValues({ title: 'General private playbook' }))
  assert.deepEqual((await f.service.listKnowledgeDocuments({ collection: 'faq' })).articles.map(item => item.id), [faq.id])
  assert.deepEqual((await f.service.listKnowledgeDocuments({ collection: 'rebuttal' })).articles.map(item => item.id), [objection.id])
  f.db.close()
})
