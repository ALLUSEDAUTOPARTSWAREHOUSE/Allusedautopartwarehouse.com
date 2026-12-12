const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function load(file, dependencies = {}, fallback = name => require(name)) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', code)(name => name in dependencies ? dependencies[name] : fallback(name), module, module.exports)
  return module.exports
}
const access = load('lib/staff-access.ts')
const policy = load('lib/knowledge-policy.ts', { '@/lib/staff-access': access })
const navigation = load('lib/knowledge-chat-navigation.ts')
const sdk = { tool: definition => definition, isStepCount: value => value, ToolLoopAgent: class { constructor(options) { Object.assign(this, options) } } }
const sources = {}
const helpers = load('lib/knowledge-assistant-tools.ts', { 'server-only': {}, ai: sdk, '@/lib/knowledge': sources, '@/lib/knowledge-policy': policy, '@/lib/knowledge-chat-navigation': navigation })
const ID = '11111111-1111-4111-8111-111111111111', REV = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333', TIME = '2026-11-28T19:00:00.000Z'
const values = content => ({ title: 'FAQ: Transmission compatibility', category: 'transmissions', partType: 'transmission', brand: null, summary: 'Confirm the exact application.', content, audience: ['sales_agent', 'support_team'], sourceLabel: 'Reviewed company guide' })
const doc = () => ({ id: ID, origin: 'managed', version: 'a'.repeat(64), status: 'published', values: values('CURRENT PUBLISHED\nFull text.'), draft: values('PRIVATE DRAFT\r\nComplete pending text.'), updatedAt: TIME, publishedAt: TIME, unexpectedSecret: 'SHOULD_NOT_PROJECT' })
const event = () => ({ id: REV, articleId: ID, actor: { id: 'owner', name: 'Reviewer', email: 'private-staff@example.test', role: 'admin' }, intent: 'save_draft', previousVersion: 'b'.repeat(64), nextVersion: 'a'.repeat(64), createdAt: TIME, document: doc() })
function fixture(overrides = {}) {
  let session = { email: 'owner@example.test' }
  const calls = []
  const deps = { workspace: 'admin', authorize: async () => { calls.push('auth'); return session }, now: () => new Date(TIME),
    listDocuments: async input => { calls.push(['search', input]); return { articles: [{ ...doc().draft, id: ID, version: doc().version, status: 'published', hasDraft: true, updatedAt: TIME, publishedAt: TIME }], page: input.page, pageSize: 20, hasMore: true, checkedAt: TIME, storageReady: true } },
    readDocument: async id => { calls.push(['document', id]); return doc() },
    readHistory: async input => { calls.push(['history', input]); return { events: [event()], articleId: input.articleId || null, page: input.page, pageSize: 20, hasMore: true, checkedAt: TIME } }, ...overrides }
  return { tools: { ...helpers.createKnowledgeWorkspaceTools(deps), ...helpers.createKnowledgeAdminTools(deps) }, calls, setSession(value) { session = value } }
}
const inputs = { searchManagedKnowledge: {}, readManagedKnowledge: { articleId: ID }, listKnowledgeRevisions: {}, readKnowledgeRevision: { articleId: ID, revisionId: REV } }

test('knowledge workspace exposes all four published collections and admin controls only to the appropriate signed-in workspace', async () => {
  for (const workspace of ['admin', 'staff']) {
    const f = fixture({ workspace }), result = await f.tools.getKnowledgeWorkspace.execute({})
    assert.deepEqual(result.collections.map(item => item.label), ['All guidance', 'FAQs', 'Rebuttals', 'History playbooks'])
    assert.ok(result.collections.every(item => item.sourceUrl.startsWith(`/${workspace}/knowledge?collection=`)))
    assert.equal(result.administration.length, workspace === 'admin' ? 3 : 0)
    if (workspace === 'staff') assert.doesNotMatch(JSON.stringify(result), /\/admin\/|manage=|upload=|history=all/)
    assert.match(result.note, /does not.*complete library/)
  }
})

test('every admin knowledge read checks current authority before storage, including a role downgrade during the same conversation', async () => {
  const f = fixture()
  await f.tools.searchManagedKnowledge.execute({})
  f.calls.length = 0; f.setSession(null)
  for (const [name, input] of Object.entries(inputs)) await assert.rejects(f.tools[name].execute(input), /sign-in is required/)
  assert.deepEqual(f.calls, Array(4).fill('auth'))
  const staff = fixture({ workspace: 'staff' })
  for (const [name, input] of Object.entries(inputs)) await assert.rejects(staff.tools[name].execute(input), /Administrator/)
  assert.equal(staff.calls.length, 0)
})

test('managed search returns bounded private metadata while exact reading preserves published and draft text separately', async () => {
  const f = fixture(), found = await f.tools.searchManagedKnowledge.execute({ collection: 'faq', q: 'Transmission', page: 2 })
  assert.deepEqual(f.calls[1], ['search', { collection: 'faq', q: 'Transmission', page: 2 }])
  assert.equal(found.page, 2); assert.equal(found.hasMore, true); assert.equal(found.articles[0].sourceUrl, `/admin/knowledge?edit=${ID}`)
  assert.doesNotMatch(JSON.stringify(found), /PRIVATE DRAFT|CURRENT PUBLISHED|SHOULD_NOT_PROJECT/)
  const result = await f.tools.readManagedKnowledge.execute({ articleId: ID })
  assert.equal(result.document.published.content, doc().values.content)
  assert.equal(result.document.draft.content, doc().draft.content)
  assert.equal(result.document.retained, null); assert.match(result.note, /not approved customer guidance/)
  assert.doesNotMatch(JSON.stringify(result), /SHOULD_NOT_PROJECT/)
})

test('draft-only and unpublished content never appear in a current-published field', async () => {
  for (const status of ['draft', 'unpublished']) {
    const f = fixture({ readDocument: async () => ({ ...doc(), status }) }), result = await f.tools.readManagedKnowledge.execute({ articleId: ID })
    assert.equal(result.document.published, null)
    assert.equal(result.document.retained !== null, status === 'unpublished')
    assert.equal(result.document.draft.content, doc().draft.content)
  }
})

test('revision index omits historical text and staff email, while its exact lookup retains the original pagination scope', async () => {
  for (const filter of [{ page: 2 }, { articleId: ID, page: 3 }]) {
    const f = fixture(), index = await f.tools.listKnowledgeRevisions.execute(filter)
    assert.doesNotMatch(JSON.stringify(index), /PRIVATE DRAFT|CURRENT PUBLISHED|private-staff@example/)
    const lookup = index.revisions[0].lookup
    assert.deepEqual(lookup, { articleId: ID, revisionId: REV, page: filter.page, historyArticleId: filter.articleId || null })
    const exact = await f.tools.readKnowledgeRevision.execute(lookup)
    assert.deepEqual(f.calls.at(-1), ['history', filter])
    assert.equal(exact.found, true); assert.equal(exact.revision.revisionId, REV)
    assert.equal(exact.revision.document.draft.content, doc().draft.content)
    assert.equal(exact.sourceUrl, `/admin/knowledge?history=${ID}`)
    assert.match(exact.note, /Historical text is not proof/)
  }
})

test('wrong article or revision references never substitute a saved snapshot, and errors never expose connection details', async () => {
  const f = fixture()
  for (const input of [{ articleId: OTHER, revisionId: REV }, { articleId: ID, revisionId: OTHER }]) {
    const result = await f.tools.readKnowledgeRevision.execute(input)
    assert.equal(result.found, false); assert.equal(result.revision, null); assert.doesNotMatch(JSON.stringify(result), /PRIVATE DRAFT/)
  }
  assert.equal((await fixture({ readDocument: async () => ({ ...doc(), id: OTHER }) }).tools.readManagedKnowledge.execute({ articleId: ID })).available, false)
  const fail = async () => { throw new Error('postgres://private:secret@host/db') }, broken = fixture({ listDocuments: fail, readDocument: fail, readHistory: fail })
  for (const [name, input] of Object.entries(inputs)) {
    const result = await broken.tools[name].execute(input)
    assert.equal(result.available, false); assert.doesNotMatch(JSON.stringify(result), /postgres|secret@|PRIVATE DRAFT/)
  }
  const missing = fixture({ listDocuments: async () => ({ storageReady: false, articles: [] }) })
  assert.equal((await missing.tools.searchManagedKnowledge.execute({})).available, false)
})

test('knowledge tool schemas reject browser role overrides, writes, external IDs and oversized searches', async () => {
  const f = fixture()
  for (const input of [{ includeDrafts: true }, { actor: 'admin' }, { collection: 'private' }, { q: 'x'.repeat(121) }]) assert.equal(f.tools.searchManagedKnowledge.inputSchema.safeParse(input).success, false)
  assert.equal(f.tools.readManagedKnowledge.inputSchema.safeParse({ articleId: '../admin' }).success, false)
  assert.equal(f.tools.readKnowledgeRevision.inputSchema.safeParse({ articleId: ID, revisionId: REV, restore: true }).success, false)
  assert.deepEqual(Object.keys(f.tools), ['getKnowledgeWorkspace', 'searchManagedKnowledge', 'readManagedKnowledge', 'listKnowledgeRevisions', 'readKnowledgeRevision'])
})

test('actual agent factories provide private knowledge tools only to admin and enable published knowledge navigation for every staff role', async () => {
  const sourceCalls = []
  sources.getKnowledgeDocument = async id => { sourceCalls.push(['document', id]); return doc() }
  sources.searchKnowledge = async input => { sourceCalls.push(['published-search', input]); return { articles: [{ ...values('Published exact article'), id: ID, version: 'a'.repeat(64), origin: 'managed', status: 'published', updatedAt: TIME, publishedAt: TIME }], checkedAt: TIME, storageReady: true, scope: 'published_all', page: 1, pageSize: 20, hasMore: false } }
  sources.getKnowledgeArticle = async id => { sourceCalls.push(['published-article', id]); return { ...values('Published exact article'), id: ID, version: 'a'.repeat(64), origin: 'managed', status: 'published', updatedAt: TIME, publishedAt: TIME } }
  const parts = load('lib/parts-assistant-tools.ts', { 'server-only': {}, ai: sdk, '@/lib/knowledge': sources, '@/lib/knowledge-policy': policy, '@/lib/portal-catalog': {} })
  const dependencies = { 'server-only': {}, ai: sdk, '@/lib/ai/model-config': { getAdminAssistantModel: () => 'local-no-inference', getAdminAssistantProviderOptions: () => undefined },
    '@/lib/admin-workflows': load('lib/admin-workflows.ts'), '@/lib/admin-command-policy': load('lib/admin-command-policy.ts', { '@/lib/staff-access': access }),
    '@/lib/crm-policy': load('lib/crm-policy.ts'), '@/lib/marketing-policy': load('lib/marketing-policy.ts'), '@/lib/staff-access': access,
    '@/lib/admin-auth': { getAdminSession: async () => ({ email: 'owner@example.test' }) },
    '@/lib/knowledge-assistant-tools': helpers, '@/lib/parts-assistant-tools': parts,
    '@/lib/operations-assistant-tools': { createOperationsAssistantTools: () => ({}) }, '@/lib/admin-analytics-tools': { createAnalyticsAssistantTools: () => ({}) },
    '@/lib/content-crm-assistant-tools': { createContentCrmAssistantTools: () => ({}) }, '@/lib/staff-provisioning-tools': { createStaffProvisioningTools: () => ({}) },
  }
  const fallback = name => name.startsWith('@/') || name === 'next/cache' ? {} : require(name)
  const admin = load('lib/admin-assistant.ts', dependencies, fallback).createAdminAssistant()
  for (const name of Object.keys(inputs)) assert.equal(typeof admin.tools[name].execute, 'function')
  const result = await admin.tools.getKnowledgeWorkspace.execute({})
  assert.equal(result.administration.length, 3)
  assert.equal((await admin.tools.readManagedKnowledge.execute({ articleId: ID })).document.draft.content, doc().draft.content)
  const published = await admin.tools.searchPartsKnowledge.execute({ collection: 'faq', q: 'compatibility' })
  const detail = await admin.tools.readPartsKnowledge.execute({ articleId: published.articles[0].id })
  assert.equal(detail.article.content, 'Published exact article'); assert.equal(detail.sourceUrl, `/admin/knowledge?articleId=${ID}`)
  assert.deepEqual(sourceCalls, [['document', ID], ['published-search', { collection: 'faq', q: 'compatibility' }], ['published-article', ID]])
  const staffModule = load('lib/staff-assistant.ts', dependencies, fallback)
  for (const role of access.STAFF_ROLES) {
    const person = { id: 'staff', email: 'staff@example.test', role, accessLevel: 'limited', exp: Date.now() / 1000 + 3600 }
    const agent = staffModule.createStaffAssistant(person, { database: { query: async () => ({ rows: [{ ...person, status: 'active' }] }) }, session: async () => person })
    assert.equal(agent.activeTools.includes('getKnowledgeWorkspace'), true)
    const staffNavigation = await agent.tools.getKnowledgeWorkspace.execute({})
    assert.equal(staffNavigation.scope, 'published_for_role'); assert.equal(staffNavigation.administration.length, 0)
    for (const name of Object.keys(inputs)) assert.equal(agent.tools[name], undefined)
    assert.match(agent.instructions, /Private drafts, uploads and saved revisions are administrator controls/)
    assert.match(agent.instructions, /collection all, faq, rebuttal or history/)
  }
})

function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function content(tree) {
  if (Array.isArray(tree)) return tree.map(content).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? content(tree.props?.children) : String(tree)
}
const ui = load('components/knowledge/knowledge-chat.tsx', { 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'next/link': { default: 'Link' }, '@/lib/knowledge-chat-navigation': navigation })

test('chatbot visibly exposes all seven admin sections, four staff collections, and editable prompts without automatic model requests', () => {
  for (const workspace of ['admin', 'staff']) {
    const drafts = [], tree = ui.KnowledgeChatShortcuts({ workspace, busy: false, onDraft: value => drafts.push(value) })
    assert.equal(drafts.length, 0)
    const buttons = nodes(tree, 'button')
    assert.equal(buttons.length, workspace === 'admin' ? 7 : 4)
    assert.deepEqual(buttons.slice(0,4).map(content), ['All guidance', 'FAQs', 'Rebuttals', 'History playbooks'])
    buttons[2].props.onClick(); assert.match(drafts[0], /collection "rebuttal"/)
    assert.ok(nodes(tree, 'Link').every(link => link.props.href.startsWith(`/${workspace}/knowledge?`) && !link.props.target))
    assert.ok(nodes(ui.KnowledgeChatShortcuts({ workspace, busy: true, onDraft() {} }), 'button').every(button => button.props.disabled))
    if (workspace === 'staff') assert.doesNotMatch(content(tree), /Manage drafts|Upload complete text|Saved revisions/)
  }
})

test('published tool evidence displays full article text and exact safe source links without private projections or executable HTML', () => {
  const long = 'Full guidance\r\n'.repeat(1300)
  const tree = ui.KnowledgeToolEvidence({ name: 'readPartsKnowledge', workspace: 'staff', output: { available: true, sourceUrl: `/staff/knowledge?articleId=${ID}`, checkedAt: TIME, article: { title: 'FAQ', content: long, version: 'a'.repeat(64), draft: 'DO_NOT_DISPLAY' }, note: 'Published article' } })
  assert.equal(nodes(tree, 'pre')[0].props.children, long)
  assert.equal(nodes(tree, 'Link')[0].props.href, `/staff/knowledge?articleId=${ID}`)
  assert.doesNotMatch(content(tree), /DO_NOT_DISPLAY/)
  const hostile = ui.KnowledgeToolEvidence({ name: 'searchPartsKnowledge', workspace: 'staff', output: { available: true, sourceUrl: 'https://attacker.test', articles: [{ title: '<script>alert(1)</script>', sourceUrl: '/admin/knowledge?manage=1', version: 'b'.repeat(64) }] } })
  assert.equal(nodes(hostile, 'Link').length, 0); assert.match(content(hostile), /<script>/)
  assert.equal(nodes(hostile, 'script').length, 0)
})

test('staff chat refuses private knowledge evidence even if a forged old tool part is supplied, and unavailable results do not show stale sources', () => {
  const output = { available: true, sourceUrl: `/admin/knowledge?edit=${ID}`, document: { draft: { content: 'PRIVATE SECRET' } } }
  const denied = ui.KnowledgeToolEvidence({ name: 'readManagedKnowledge', output, workspace: 'staff' })
  assert.equal(denied.props.role, 'alert'); assert.doesNotMatch(content(denied), /PRIVATE SECRET/)
  assert.equal(ui.KnowledgeToolEvidence({ name: 'readPartsKnowledge', output: { ...output, available: false }, workspace: 'admin' }), null)
})
