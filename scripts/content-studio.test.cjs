const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID, createHash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(file, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'module', 'exports', outputText)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const productPolicy = load('lib/product-editor-policy.ts')
const presets = load('lib/ai/model-presets.ts')
const policy = load('lib/content-studio-policy.ts', { '@/lib/product-editor-policy': productPolicy, '@/lib/ai/model-presets': presets })
const portal = load('lib/portal-employee.ts', { 'server-only': {}, '@/lib/admin-auth': {}, '@/lib/staff-auth': {} })
const { ProductEditorError } = load('lib/product-editor.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': {}, '@/lib/staff-auth': {}, '@/lib/brand-catalog': {}, '@/lib/catalog-reset-policy': {}, '@/lib/product-editor-policy': productPolicy })
const NOW = '2026-11-28T18:00:00.000Z'
const target = { kind: 'catalog', brand: 'ford', slug: 'engine-one' }
const owner = () => ({ id: 'admin:owner@example.test', email: 'owner@example.test', name: 'Owner', role: 'admin', source: 'owner', administrator: true, sessionVersion: 0 })
const staff = () => ({ id: 'staff_all', email: 'staff@example.test', name: 'Staff Admin', role: 'sales_agent', source: 'staff', administrator: true, sessionVersion: 4 })
const values = () => ({ title: 'Ford recorded engine', description: 'Private source description is not model context', price: 1000, images: ['https://images.example.test/engine.jpg'], category: 'engine', model: 'F-150', year: '2017', availability: 'in_stock', quantity: 2, condition: 'used', brand: 'ford', excludeFromFeed: false })
const generate = (changes = {}) => ({ action: 'generate', requestId: randomUUID(), format: 'listing', target, ...changes })
const guide = (changes = {}) => ({ action: 'generate', requestId: randomUUID(), format: 'buyer_guide', topic: { brand: 'ford', part: 'engine' }, days: 90, ...changes })
const review = (run, action, changes = {}) => ({ action, requestId: randomUUID(), runId: run.id, expectedRevision: run.revision, reason: 'Reviewed against the exact source', ...changes })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }
const codeIs = (code, status) => error => error.code === code && (status === undefined || error.status === status)

/** Execute the production SQL and schema against SQLite. Only PostgreSQL casts,
 * date syntax, row/advisory locks and array parameters are adapted. A connection
 * mutex gives real BEGIN/COMMIT/ROLLBACK isolation for concurrent service calls;
 * no business result is returned by matching a query string. */
function fixture(options = {}) {
  const db = new DatabaseSync(':memory:')
  let actor = owner(), tail = Promise.resolve(), active = 0, tick = 0, beginHook = null
  let failAudit = null, loseCommitAction = null, planImplementation, saveImplementation, productReads = 0
  let version = 'a'.repeat(64), liveValues = values(), draftValues = null
  const calls = [], planCalls = [], sdkCalls = [], saveCalls = [], saves = new Map()
  let productSideEffects = 0
  db.function('test_now', () => new Date(new Date(NOW).getTime() + tick++).toISOString())
  db.function('before_days', (now, days) => new Date(new Date(now).getTime() - days * 86400000).toISOString())
  db.function('before_minutes', (now, minutes) => new Date(new Date(now).getTime() - minutes * 60000).toISOString())
  db.function('regexp_replace', (input, expression, replacement, flags) => String(input || '').replace(new RegExp(expression, flags), replacement))
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(readFileSync('scripts/content-studio.sql', 'utf8').replace(/public\./g, '').replace(/DEFAULT now\(\)/gi, 'DEFAULT (test_now())'))
  db.exec(`CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER); INSERT INTO admin_security_settings VALUES(1,0);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    INSERT INTO staff_members VALUES('staff_all','Live Staff Admin','staff@example.test','sales_agent','active','all');
    INSERT INTO staff_credentials VALUES('staff_all',4);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,make TEXT,part_type TEXT,created_at TEXT);
    CREATE TABLE crm_record_classifications(record_type TEXT,record_id TEXT,is_test INTEGER,PRIMARY KEY(record_type,record_id));
    CREATE TABLE manual_products(brand TEXT,slug TEXT,name TEXT,model TEXT,year TEXT,category TEXT,condition TEXT);
    CREATE TABLE listings(id TEXT PRIMARY KEY,title TEXT,category TEXT,condition TEXT,specifications TEXT);
    CREATE TABLE product_publication_links(listing_id TEXT PRIMARY KEY,brand TEXT,slug TEXT);
    INSERT INTO manual_products VALUES('ford','engine-one','Ford recorded engine','F-150','2017','engine','used');
    INSERT INTO listings VALUES('listing_1','Ford engine','engine','used','{}');
    INSERT INTO product_publication_links VALUES('listing_1','ford','engine-one');
    INSERT INTO leads VALUES(1,'Ford','engine','2026-11-20T18:00:00.000Z');`)
  async function acquire() {
    const previous = tail
    let unlock
    tail = new Promise(resolve => { unlock = resolve })
    await previous
    return unlock
  }
  function execute(sql, args = [], source = 'client', actions = []) {
    calls.push({ sql, args: structuredClone(args), source })
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 }
    if (sql.includes('INSERT INTO public.content_studio_events')) {
      actions.push(args[4])
      if (failAudit === args[4]) throw Error('private audit storage detail')
    }
    const bound = []
    let translated = sql.replace(/public\./g, '')
      .replace(/ FOR (?:UPDATE|SHARE)(?: OF [a-z,]+)?/g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replaceAll("trim(both '-' from regexp_replace(lower(trim(l.make)),'[^a-z0-9]+','-','g'))", "trim(regexp_replace(lower(trim(l.make)),'[^a-z0-9]+','-','g'),'-')")
      .replace(/=ANY\((\$\d+)::text\[\]\)/g, ' IN (SELECT value FROM json_each($1))')
      .replace(/NOW\(\)-INTERVAL '90 days'/g, 'before_days(test_now(),90)')
      .replace(/NOW\(\)-INTERVAL '10 minutes'/g, 'before_minutes(test_now(),10)')
      .replace(/NOW\(\)-\((\$\d+)::int \* INTERVAL '1 day'\)/g, 'before_days(test_now(),$1)')
      .replace(/::(?:jsonb|json|text|timestamptz|int)/g, '')
      .replace(/\bNOW\(\)/gi, 'test_now()')
    translated = translated.replace(/\$(\d+)/g, (_, n) => {
      const value = args[Number(n) - 1]
      bound.push(Array.isArray(value) ? JSON.stringify(value) : value === true ? 1 : value === false ? 0 : value ?? null)
      return '?'
    })
    try {
      const rows = db.prepare(translated).all(...bound).map(row => ({ ...row }))
      return { rows, rowCount: rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      error.sql = translated
      throw error
    }
  }
  const database = {
    async query(sql, args) { const unlock = await acquire(); try { return execute(sql, args, 'pool') } finally { unlock() } },
    async connect() {
      let unlock, started = false
      const actions = []
      return {
        async query(sql, args) {
          if (sql === 'BEGIN') {
            unlock = await acquire()
            if (beginHook) { const hook = beginHook; beginHook = null; hook() }
            calls.push({ sql, args: [], source: 'client' }); db.exec('BEGIN'); started = true; active++
            return { rows: [] }
          }
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            calls.push({ sql, args: [], source: 'client' })
            if (!started) return { rows: [] }
            try {
              db.exec(sql)
              if (sql === 'COMMIT' && loseCommitAction && actions.includes(loseCommitAction)) { loseCommitAction = null; throw Error('commit acknowledgement lost') }
            } finally { started = false; active--; unlock?.(); unlock = null }
            return { rows: [] }
          }
          assert.equal(started, true, 'Client work must be inside its transaction')
          return execute(sql, args, 'client', actions)
        },
        release() { if (started) { db.exec('ROLLBACK'); active--; started = false }; unlock?.(); unlock = null },
      }
    },
  }
  const authorize = async () => { if (!actor) throw new portal.PortalAccessError(); return { ...actor } }
  function document() { return { target, version, values: structuredClone(liveValues), draft: draftValues && structuredClone(draftValues), publication: { published: true, publicPath: '/brands/ford/engine-one', source: 'manual' }, brandOptions: [{ slug: 'ford', label: 'Ford' }], image: { src: '', generatedSrc: '', fallbackSrc: '', illustrative: true }, warnings: [] } }
  const product = async () => { productReads++; return document() }
  async function saveProduct(input) {
    saveCalls.push(structuredClone(input))
    if (saveImplementation) return saveImplementation(input, performSave)
    return performSave(input)
  }
  function performSave(input) {
    const payload = JSON.stringify(input), previous = saves.get(input.requestId)
    if (previous) { assert.equal(payload, previous.payload, 'A retry must preserve the exact product mutation'); return structuredClone(previous.response) }
    if (input.expectedVersion !== version) throw new ProductEditorError('Product source changed', 409, 'PRODUCT_STALE')
    productPolicy.productEditorValuesSchema.parse(input.values)
    draftValues = structuredClone(input.values); version = createHash('sha256').update(payload).digest('hex'); productSideEffects++
    const response = { document: document(), message: 'Draft saved' }
    saves.set(input.requestId, { payload, response })
    return structuredClone(response)
  }
  const plan = async (source, input, model) => {
    planCalls.push({ source: structuredClone(source), input: structuredClone(input), model })
    assert.equal(db.prepare('SELECT status FROM content_studio_runs WHERE id=?').get(input.requestId)?.status, 'generating', 'Provider work requires a durable generation receipt')
    return planImplementation ? planImplementation(source, input, model) : structuredClone(policy.DEFAULT_CONTENT_PLAN)
  }
  const module = load('lib/content-studio.ts', {
    'server-only': {}, '@/lib/db': { pool: database },
    '@/lib/brand-catalog': { BRAND_DIRECTORY: [{ slug: 'ford', label: 'Ford' }, { slug: 'chevrolet', label: 'Chevrolet' }] },
    '@/lib/site-policy': { PHONE_DISPLAY: '(888) 555-0100' },
    '@/lib/ai/model-config': { getAdminAssistantModel: value => value === 'default' ? 'openai/gpt-4o-mini' : value, getAdminAssistantProviderOptions: () => undefined },
    '@/lib/portal-employee': { ...portal, requirePortalEmployee: authorize },
    '@/lib/product-editor': { getProductEditor: product, mutateProductEditor: saveProduct, ProductEditorError },
    '@/lib/product-editor-policy': productPolicy, '@/lib/content-studio-policy': policy,
    ai: { Output: { object: input => input }, generateText: async input => { sdkCalls.push(input); return { output: structuredClone(policy.DEFAULT_CONTENT_PLAN) } } },
  })
  const service = module.createContentStudioService({ database, authorize, product, saveProduct, ...(!options.sdk ? { plan } : {}), now: () => new Date(NOW) })
  return {
    db, database, service, module, calls, planCalls, sdkCalls, saveCalls,
    setActor(value) { actor = value }, setPlan(fn) { planImplementation = fn }, setSave(fn) { saveImplementation = fn },
    setVersion(value) { version = value }, setDraft(value) { draftValues = structuredClone(value) },
    setLive(value) { liveValues = structuredClone(value) }, currentProduct: document,
    setSpecs(value) { db.prepare('UPDATE listings SET specifications=?').run(JSON.stringify(value)) },
    onBegin(fn) { beginHook = fn }, failAudit(action) { failAudit = action }, loseCommit(action) { loseCommitAction = action },
    productReads: () => productReads, sideEffects: () => productSideEffects, active: () => active,
    events: () => db.prepare('SELECT * FROM content_studio_events ORDER BY rowid').all(),
    row: id => db.prepare('SELECT * FROM content_studio_runs WHERE id=?').get(id),
  }
}
async function approved(f, input = generate()) { const run = await f.service.mutate(input); return f.service.mutate(review(run, 'approve')) }

test('content schemas accept only bounded source-backed layouts and normalize request UUIDs', () => {
  const id = randomUUID().toUpperCase(), parsed = policy.contentGenerateSchema.parse(generate({ requestId: id }))
  assert.equal(parsed.requestId, id.toLowerCase()); assert.equal(parsed.engine, 'template')
  for (const invalid of [
    { ...policy.DEFAULT_CONTENT_PLAN, title: 'Invented fully tested 50k mile unit' },
    { ...policy.DEFAULT_CONTENT_PLAN, sections: ['recorded_details', 'condition_check', 'quote_next_steps'] },
    { ...policy.DEFAULT_CONTENT_PLAN, sections: ['recorded_details', 'fitment_check', 'fitment_check'] },
    { ...policy.DEFAULT_CONTENT_PLAN, tone: 'guaranteed' },
  ]) assert.equal(policy.contentPlanSchema.safeParse(invalid).success, false)
  for (const invalid of [generate({ model: 'browser/arbitrary-provider' }), generate({ actorId: 'forged' }), guide({ days: 365 }), guide({ topic: { brand: 'https://external.test', part: 'engine' } })]) assert.equal(policy.contentMutationSchema.safeParse(invalid).success, false)
  const action = policy.contentReviewSchema.parse({ action: 'approve', requestId: id, runId: id, expectedRevision: id, reason: 'Reviewed' })
  assert.equal(action.runId, id.toLowerCase()); assert.equal(action.expectedRevision, id.toLowerCase())
})

test('template generation records exact evidence and leaves absent VIN, mileage and warranty unknown', async () => {
  const f = fixture(), run = await f.service.mutate(generate())
  assert.equal(run.status, 'pending_review'); assert.equal(run.model, null); assert.equal(run.publicUrl, null)
  assert.equal(run.evidence.facts.make, 'Ford'); assert.equal(run.evidence.facts.model, 'F-150'); assert.equal(run.evidence.facts.year, '2017')
  for (const field of ['vin', 'mileage', 'warranty']) assert.equal(run.evidence.facts[field], null)
  assert.ok(run.draft.missingFields.includes('VIN')); assert.ok(run.draft.missingFields.includes('Mileage')); assert.ok(run.draft.missingFields.includes('Unit warranty terms'))
  assert.match(run.draft.faqs[1].answer, /mileage is not established/); assert.match(run.draft.body, /does not establish compatibility/)
  assert.doesNotMatch(JSON.stringify(run.draft), /Private source description|50,000|90-day warranty|guaranteed fit/i)
  assert.deepEqual(f.events().map(event => event.action), ['generation_started', 'generation_completed']); assert.equal(f.planCalls.length, 0); assert.equal(f.saveCalls.length, 0)
  assert.equal(await f.module.getPublishedContentPage(run.id), null); f.db.close()
})

test('recorded structured specifications enter copy exactly; malformed unknown values are not guessed', async () => {
  const f = fixture()
  f.setSpecs({ vin: 'NOT-A-VIN', mileage: 'estimated 50k', warranty: 'x'.repeat(401), engine: '3.5L V6', transmission: '6-speed automatic', customerEmail: 'private@example.test', invoiceToken: 'must-never-enter-copy' })
  const missing = await f.service.mutate(generate())
  assert.equal(missing.evidence.facts.vin, null); assert.equal(missing.evidence.facts.mileage, null); assert.equal(missing.evidence.facts.warranty, null)
  f.setSpecs({ vin: '1ftfw1et1efb12345', mileage: 43210, warranty: 'Recorded unit terms: 30 days, parts only', engine: '3.5L V6', transmission: '6-speed automatic' })
  const exact = await f.service.mutate(generate())
  assert.equal(exact.evidence.facts.vin, '1FTFW1ET1EFB12345'); assert.equal(exact.evidence.facts.mileage, '43210')
  assert.match(exact.draft.body, /Mileage: 43210/); assert.match(exact.draft.body, /3\.5L V6/); assert.match(exact.draft.faqs[1].answer, /30 days, parts only/)
  assert.doesNotMatch(JSON.stringify(missing.draft), /private@example|must-never-enter-copy|estimated 50k/); f.db.close()
})

test('AI receives only source facts and enum layout output with bounded calls and no factual prose channel', async () => {
  const f = fixture({ sdk: true }), run = await f.service.mutate(generate({ engine: 'ai', model: 'anthropic/claude-haiku-4.5' }))
  assert.equal(run.status, 'pending_review'); assert.equal(f.sdkCalls.length, 1)
  const call = f.sdkCalls[0], prompt = JSON.parse(call.prompt)
  assert.deepEqual(Object.keys(prompt).sort(), ['audience', 'facts', 'format']); assert.equal(call.model, 'anthropic/claude-haiku-4.5')
  assert.equal(call.maxRetries, 0); assert.equal(call.maxOutputTokens, 900); assert.ok(call.abortSignal instanceof AbortSignal)
  assert.doesNotMatch(call.prompt, /Private source description|price|customerEmail|requestId/); assert.equal(call.output.schema, policy.contentPlanSchema)
  assert.equal(f.calls.some(call => /INSERT INTO.*content_studio_pages/.test(call.sql)), false); f.db.close()
})

test('concurrent identical generation has one durable receipt and at most one provider attempt', async () => {
  const f = fixture(), entered = deferred(), finish = deferred(), input = generate({ engine: 'ai' })
  f.setPlan(async () => { entered.resolve(); await finish.promise; return policy.DEFAULT_CONTENT_PLAN })
  const pending = f.service.mutate(input); await entered.promise
  const duplicate = await f.service.mutate(structuredClone(input))
  assert.equal(duplicate.status, 'generating'); assert.equal(f.planCalls.length, 1)
  finish.resolve(); const completed = await pending
  assert.equal(completed.status, 'pending_review'); assert.equal((await f.service.mutate(input)).revision, completed.revision)
  assert.equal(f.events().filter(event => event.action === 'generation_started').length, 1)
  await assert.rejects(f.service.mutate({ ...input, audience: 'mechanic' }), codeIs('CONTENT_REQUEST_CONFLICT', 409))
  f.setActor({ ...owner(), id: 'admin:other@example.test', email: 'other@example.test' })
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_REQUEST_CONFLICT', 409)); assert.equal(f.planCalls.length, 1); f.db.close()
})

test('failed generation audit rolls back the prepared run and never invokes the provider', async () => {
  const f = fixture(), input = generate({ engine: 'ai' }); f.failAudit('generation_started')
  await assert.rejects(f.service.mutate(input), error => error.status === 503 && !/private audit/.test(error.message))
  assert.equal(f.row(input.requestId), undefined); assert.equal(f.events().length, 0); assert.equal(f.planCalls.length, 0); assert.equal(f.active(), 0); f.db.close()
})

test('lost preparation commit acknowledgement preserves generating receipt and never repeats uncertain work', async () => {
  const f = fixture(), input = generate({ engine: 'ai' }); f.loseCommit('generation_started')
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_SAVE_UNCERTAIN', 503))
  assert.equal(f.row(input.requestId).status, 'generating'); assert.equal(f.planCalls.length, 0)
  const retried = await f.service.mutate(input)
  assert.equal(retried.status, 'generating'); assert.equal(f.planCalls.length, 0); assert.equal(f.events().length, 1); f.db.close()
})

test('lost completion acknowledgement cannot downgrade the durable completed draft to failed', async () => {
  const f = fixture(), input = generate({ engine: 'ai' }); f.loseCommit('generation_completed')
  const result = await f.service.mutate(input)
  assert.equal(result.status, 'pending_review'); assert.equal(result.error, null); assert.equal(f.planCalls.length, 1)
  assert.equal(f.events().some(event => event.action === 'generation_failed'), false)
  await f.service.mutate(input); assert.equal(f.planCalls.length, 1); f.db.close()
})

test('invalid model output or provider failure is recorded honestly and exact retry makes no new attempt', async () => {
  for (const output of [async () => ({ ...policy.DEFAULT_CONTENT_PLAN, prose: 'Guaranteed fit with a free warranty' }), async () => { throw Error('private provider token') }]) {
    const f = fixture(), input = generate({ engine: 'ai' }); f.setPlan(output)
    const run = await f.service.mutate(input)
    assert.equal(run.status, 'failed'); assert.equal(run.draft, null); assert.match(run.error, /provider attempt may have occurred/)
    assert.doesNotMatch(JSON.stringify(run), /private provider token|Guaranteed fit/)
    await f.service.mutate(input); assert.equal(f.planCalls.length, 1)
    await assert.rejects(f.service.mutate(review(run, 'publish_page')), error => error.status === 409)
    assert.equal(await f.module.getPublishedContentPage(run.id), null); f.db.close()
  }
})

test('AI rate gate counts failed receipts and rejects the sixth new attempt without touching prior results', async () => {
  const f = fixture(); f.setPlan(async () => { throw Error('provider unavailable') })
  for (let index = 0; index < 5; index++) assert.equal((await f.service.mutate(generate({ engine: 'ai' }))).status, 'failed')
  const input = generate({ engine: 'ai' })
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_RATE_LIMIT', 429))
  assert.equal(f.planCalls.length, 5); assert.equal(f.row(input.requestId), undefined); f.db.close()
})

test('backlog uses recorded operational enquiries, excludes confirmed tests and returns working source links', async () => {
  const f = fixture()
  f.db.exec("INSERT INTO leads VALUES(2,'FORD','engine','2026-11-21T18:00:00.000Z'),(3,'Ford','engine','2026-11-22T18:00:00.000Z'),(4,'Chevrolet','starter motor','2026-11-23T18:00:00.000Z'),(5,'Ford','engine','2026-01-01T18:00:00.000Z'),(6,'Unknown Make','engine','2026-11-24T18:00:00.000Z'); INSERT INTO crm_record_classifications VALUES('quote','2',1),('quote','3',0)")
  const backlog = await f.service.backlog()
  assert.equal(backlog.days, 90); assert.equal(backlog.limit, 30); assert.equal(backlog.topics.length, 2)
  assert.deepEqual(backlog.topics.map(item => [item.brand, item.part, item.enquiries]), [['ford', 'engine', 2], ['chevrolet', 'starter', 1]])
  assert.equal(backlog.topics[0].sourceUrl, '/admin/quotes?q=Ford'); assert.match(backlog.population, /unreviewed records included/)
  const run = await f.service.mutate(guide())
  assert.equal(run.evidence.topic.enquiries, 2); assert.equal(run.evidence.sourceUrl, '/admin/quotes?q=Ford')
  assert.equal(run.evidence.facts.model, null); assert.match(run.draft.body, /not an offer for a specific unit/)
  await assert.rejects(f.service.mutate(guide({ topic: { brand: 'ford', part: 'sensor' } })), codeIs('CONTENT_TOPIC_EMPTY', 409)); f.db.close()
})

test('absent classification storage fails closed before topic generation or provider work', async () => {
  const f = fixture(); f.db.exec('DROP TABLE crm_record_classifications')
  await assert.rejects(f.service.backlog(), codeIs('CONTENT_STORAGE_UNAVAILABLE', 503))
  await assert.rejects(f.service.mutate(guide({ engine: 'ai' })), codeIs('CONTENT_STORAGE_UNAVAILABLE', 503))
  assert.equal(f.events().length, 0); assert.equal(f.planCalls.length, 0); f.db.close()
})

test('publishing and product saving require a separate recorded approval and cannot cross source formats', async () => {
  const f = fixture(), listing = await f.service.mutate(generate()), page = await f.service.mutate(guide())
  for (const [run, action] of [[listing, 'save_product_draft'], [page, 'publish_page']]) await assert.rejects(f.service.mutate(review(run, action)), error => error.status === 409)
  const approvedListing = await f.service.mutate(review(listing, 'approve')), approvedPage = await f.service.mutate(review(page, 'approve'))
  await assert.rejects(f.service.mutate(review(approvedListing, 'publish_page')), error => error.status === 409)
  await assert.rejects(f.service.mutate(review(approvedPage, 'save_product_draft')), error => error.status === 409)
  assert.equal(f.saveCalls.length, 0); assert.equal(f.db.prepare('SELECT count(*) AS n FROM content_studio_pages').get().n, 0); f.db.close()
})

test('changed product evidence blocks new approvals and handoffs, while a recorded review replay remains authoritative', async () => {
  const f = fixture(), run = await f.service.mutate(generate()), input = review(run, 'approve')
  const result = await f.service.mutate(input); f.setVersion('b'.repeat(64))
  const reads = f.productReads(), replay = await f.service.mutate(input)
  assert.equal(replay.status, 'approved'); assert.equal(replay.revision, result.revision); assert.equal(f.productReads(), reads)
  await assert.rejects(f.service.mutate(review(result, 'save_product_draft')), codeIs('CONTENT_SOURCE_CHANGED', 409))
  assert.equal(f.saveCalls.length, 0)
  await assert.rejects(f.service.mutate({ ...input, reason: 'A different decision' }), codeIs('CONTENT_REQUEST_CONFLICT', 409))
  f.setVersion('a'.repeat(64)); const second = await f.service.mutate(generate()); f.setVersion('c'.repeat(64))
  await assert.rejects(f.service.mutate(review(second, 'approve')), codeIs('CONTENT_SOURCE_CHANGED', 409))
  assert.equal(f.row(second.id).status, 'pending_review'); f.db.close()
})

test('review version conflicts and a reused action UUID cannot overwrite another review or actor', async () => {
  const f = fixture(), run = await f.service.mutate(generate()), decision = review(run, 'approve')
  const approvedRun = await f.service.mutate(decision)
  await assert.rejects(f.service.mutate(review(run, 'reject')), codeIs('CONTENT_STALE', 409))
  await assert.rejects(f.service.mutate({ ...review(approvedRun, 'reject'), requestId: decision.requestId }), codeIs('CONTENT_REQUEST_CONFLICT', 409))
  f.setActor({ ...owner(), id: 'admin:second@example.test', email: 'second@example.test' })
  await assert.rejects(f.service.mutate(decision), codeIs('CONTENT_REQUEST_CONFLICT', 409))
  assert.equal(f.row(run.id).status, 'approved'); assert.equal(f.events().filter(event => event.action === 'approve').length, 1); f.db.close()
})

test('approved public page is an allowlisted snapshot, and unpublication immediately removes public visibility', async () => {
  const f = fixture(), run = await approved(f, guide({ requestId: randomUUID().toUpperCase() }))
  assert.equal(await f.module.getPublishedContentPage(run.id), null)
  const input = review(run, 'publish_page', { requestId: randomUUID().toUpperCase(), runId: run.id.toUpperCase(), expectedRevision: run.revision.toUpperCase() })
  const published = await f.service.mutate(input)
  assert.equal(published.status, 'published'); assert.equal(published.publicUrl, `/parts-guides/${run.id}`)
  f.calls.length = 0
  const document = await f.module.getPublishedContentPage(run.id.toUpperCase()), index = await f.module.listPublishedContentPages()
  assert.deepEqual(Object.keys(document).sort(), ['body', 'faqs', 'publishedAt', 'seoDescription', 'seoTitle', 'title'])
  assert.equal(document.title, published.draft.title); assert.equal(index.pages[0].slug, run.id); assert.equal(index.hasMore, false)
  assert.equal(f.calls.some(call => call.sql.includes('content_studio_runs')), false, 'Public reads must not inspect private runs')
  assert.doesNotMatch(JSON.stringify(document), /actorName|reviewReason|fingerprint|customerEmail|sourceUrl|requestId/)
  const hidden = await f.service.mutate(review(published, 'unpublish_page'))
  assert.equal(hidden.status, 'approved'); assert.equal(hidden.publicUrl, null); assert.equal(await f.module.getPublishedContentPage(run.id), null)
  assert.deepEqual((await f.module.listPublishedContentPages()).pages, []); assert.equal(await f.module.getPublishedContentPage('bad-slug'), null); f.db.close()
})

test('publication audit failure rolls back page visibility, review status and receipt atomically', async () => {
  const f = fixture(), run = await approved(f, guide()), input = review(run, 'publish_page'); f.failAudit('publish_page')
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_UNAVAILABLE', 503))
  assert.equal(f.row(run.id).status, 'approved'); assert.equal(f.row(run.id).revision, run.revision)
  assert.equal(await f.module.getPublishedContentPage(run.id), null); assert.equal(f.events().some(event => event.id === input.requestId), false)
  f.failAudit(null); const saved = await f.service.mutate(input); assert.equal(saved.status, 'published'); f.db.close()
})

test('lost publication commit acknowledgement is recovered by the same receipt without a second publication', async () => {
  const f = fixture(), run = await approved(f, guide()), input = review(run, 'publish_page'); f.loseCommit('publish_page')
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_SAVE_UNCERTAIN', 503))
  assert.equal(f.row(run.id).status, 'published'); assert.ok(await f.module.getPublishedContentPage(run.id))
  const saved = await f.service.mutate(input)
  assert.equal(saved.status, 'published'); assert.equal(f.events().filter(event => event.action === 'publish_page').length, 1); f.db.close()
})

test('content handoff preserves every existing private draft non-copy field and uses that draft as evidence', async () => {
  const f = fixture(), draft = { ...values(), price: 1500.5, images: ['https://images.example.test/private-draft.jpg'], model: 'Mustang', year: '2019', condition: 'remanufactured', quantity: 0, availability: 'out_of_stock', excludeFromFeed: true }
  f.setDraft(draft); const run = await approved(f)
  assert.equal(run.evidence.facts.model, 'Mustang'); assert.equal(run.evidence.facts.year, '2019'); assert.equal(run.evidence.facts.condition, 'remanufactured')
  assert.equal(run.evidence.product.values.price, 1500.5); assert.equal(f.currentProduct().values.price, 1000)
  const saved = await f.service.mutate(review(run, 'save_product_draft'))
  assert.equal(saved.status, 'saved_draft'); assert.equal(saved.publicUrl, null); assert.equal(f.saveCalls[0].intent, 'save_draft')
  for (const key of Object.keys(draft).filter(key => !['title', 'description'].includes(key))) assert.deepEqual(f.saveCalls[0].values[key], draft[key], key)
  assert.equal(f.currentProduct().values.price, 1000, 'Public product values are unchanged by a private handoff')
  assert.equal(f.sideEffects(), 1); assert.equal(f.db.prepare('SELECT count(*) AS n FROM content_studio_pages').get().n, 0); f.db.close()
})

test('unknown product save acknowledgement keeps its stable receipt and exact retry causes no duplicate write', async () => {
  const f = fixture(), run = await approved(f), input = review(run, 'save_product_draft')
  let first = true
  f.setSave(async (value, save) => { assert.equal(f.active(), 0); const result = save(value); if (first) { first = false; throw Error('unknown upstream acknowledgement') }; return result })
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_UNAVAILABLE', 503))
  assert.equal(f.row(run.id).status, 'handoff_pending'); assert.equal(f.sideEffects(), 1)
  const reads = f.productReads(), recovered = await f.service.mutate(input)
  assert.equal(recovered.status, 'saved_draft'); assert.equal(f.productReads(), reads, 'Unknown acknowledgement must not be blocked by its own saved version change')
  assert.equal(f.sideEffects(), 1); assert.equal(f.saveCalls.length, 2); assert.deepEqual(f.saveCalls[0], f.saveCalls[1])
  assert.equal(f.saveCalls[0].requestId, input.requestId); assert.equal(f.events().filter(event => event.action === 'product_draft_saved').length, 1); f.db.close()
})

test('concurrent exact handoff retries both recover saved state and finalize only once', async () => {
  const f = fixture(), run = await approved(f), input = review(run, 'save_product_draft'), entered = deferred(), release = deferred()
  f.setSave(async (value, save) => { const saved = save(value); if (f.saveCalls.length === 1) entered.resolve(); else release.resolve(); await release.promise; return saved })
  const first = f.service.mutate(input); await entered.promise
  const second = f.service.mutate(structuredClone(input)); const results = await Promise.all([first, second])
  assert.deepEqual(results.map(result => result.status), ['saved_draft', 'saved_draft'])
  assert.equal(f.sideEffects(), 1); assert.equal(f.saveCalls.length, 2); assert.equal(f.events().filter(event => event.action === 'save_product_draft').length, 1)
  assert.equal(f.events().filter(event => event.action === 'product_draft_saved').length, 1); f.db.close()
})

test('failed handoff finalization audit preserves pending status and safe exact replay after the product saved', async () => {
  const f = fixture(), run = await approved(f), input = review(run, 'save_product_draft'); f.failAudit('product_draft_saved')
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_UNAVAILABLE', 503))
  assert.equal(f.sideEffects(), 1); assert.equal(f.row(run.id).status, 'handoff_pending'); assert.equal(f.events().filter(event => event.action === 'product_draft_saved').length, 0)
  f.failAudit(null); assert.equal((await f.service.mutate(input)).status, 'saved_draft'); assert.equal(f.sideEffects(), 1); f.db.close()
})

test('a confirmed stale product refuses the handoff without a write and exact replay returns the terminal failure', async () => {
  const f = fixture(), run = await approved(f), input = review(run, 'save_product_draft')
  f.setSave(async (value, save) => { f.setVersion('d'.repeat(64)); return save(value) })
  const refused = await f.service.mutate(input)
  assert.equal(refused.status, 'failed'); assert.match(refused.error, /No product write occurred for this request/)
  assert.equal(f.sideEffects(), 0); assert.equal(f.saveCalls.length, 1)
  const event = f.events().find(event => event.action === 'product_draft_refused')
  assert.deepEqual(JSON.parse(event.detail), { reason: 'PRODUCT_STALE', sourceUrl: '/admin/products/ford/engine-one', productWriteOccurred: false })
  assert.equal((await f.service.mutate(input)).status, 'failed'); assert.equal(f.saveCalls.length, 1)
  assert.equal(f.events().filter(event => event.action === 'product_draft_refused').length, 1); f.db.close()
})

test('an uncertain typed product failure remains pending and never claims no write occurred', async () => {
  const f = fixture(), run = await approved(f), input = review(run, 'save_product_draft')
  f.setSave(async (value, save) => { save(value); throw new ProductEditorError('Save acknowledgement lost', 503, 'PRODUCT_SAVE_UNCERTAIN') })
  await assert.rejects(f.service.mutate(input), codeIs('CONTENT_PRODUCT_PRODUCT_SAVE_UNCERTAIN', 503))
  assert.equal(f.row(run.id).status, 'handoff_pending'); assert.equal(f.row(run.id).error_message, null)
  assert.equal(f.sideEffects(), 1); assert.equal(f.events().some(event => event.action === 'product_draft_refused'), false)
  f.setSave(null); assert.equal((await f.service.mutate(input)).status, 'saved_draft'); assert.equal(f.sideEffects(), 1); f.db.close()
})

test('limited or absent actors cannot read or generate; owner and staff credential revocations are checked inside transactions', async () => {
  const f = fixture(); f.setActor(null)
  await assert.rejects(f.service.mutate(generate()), codeIs('UNAUTHORIZED', 401)); assert.equal(f.calls.length, 0)
  f.setActor({ ...staff(), administrator: false })
  await assert.rejects(f.service.listRuns(), codeIs('FORBIDDEN', 403)); await assert.rejects(f.service.mutate(generate()), codeIs('FORBIDDEN', 403))
  assert.equal(f.calls.length, 0)
  f.setActor(owner()); f.onBegin(() => f.db.exec('UPDATE admin_security_settings SET session_version=1 WHERE id=1'))
  await assert.rejects(f.service.mutate(generate()), codeIs('ACCESS_CHANGED', 401)); assert.equal(f.events().length, 0)
  f.setActor(staff()); f.onBegin(() => f.db.exec('UPDATE staff_credentials SET session_version=5 WHERE staff_id=\'staff_all\''))
  await assert.rejects(f.service.mutate(generate()), codeIs('ACCESS_CHANGED', 401)); assert.equal(f.events().length, 0)
  f.setActor({ ...owner(), sessionVersion: null }); await assert.rejects(f.service.listRuns(), codeIs('ACCESS_CHANGED', 401))
  assert.equal(f.planCalls.length, 0); assert.equal(f.active(), 0); f.db.close()
})

test('saved audit uses the server-derived live staff identity and lists bounded private results', async () => {
  const f = fixture(); f.setActor(staff())
  const run = await f.service.mutate(generate()), decision = review(run, 'approve')
  await f.service.mutate(decision)
  const events = await f.service.events(run.id), snapshot = await f.service.listRuns()
  assert.equal(events.limit, 100); assert.ok(events.events.every(event => event.actorName === 'Live Staff Admin'))
  assert.ok(f.events().every(event => event.actor_id === 'staff_all')); assert.equal(snapshot.page, 1); assert.equal(snapshot.hasMore, false)
  assert.equal(snapshot.runs[0].status, 'approved'); assert.match(snapshot.contactConfiguration.note, /does not send messages/)
  await assert.rejects(f.service.listRuns(0), codeIs('CONTENT_INVALID', 400)); await assert.rejects(f.service.getRun(randomUUID()), codeIs('CONTENT_NOT_FOUND', 404)); f.db.close()
})
