const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
function load(file, dependencies = {}, fallback = name => require(name)) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : fallback(name), module, module.exports)
  return module.exports
}
const presets = load('lib/ai/model-presets.ts')
const modelConfig = load('lib/ai/model-config.ts', { 'server-only': {}, '@/lib/ai/model-presets': presets })
const requestHelpers = load('lib/ai/assistant-request.ts', { 'server-only': {}, '@/lib/ai/model-presets': presets })
const selections = ['default', ...presets.ADMIN_AI_MODEL_PRESETS.map(item => item.model)]
const question = { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Show recorded evidence.' }] }
const approval = { id: 'assistant-1', role: 'assistant', parts: [{ type: 'tool-setProductHidden', toolCallId: 'call-1', state: 'approval-responded', input: { brand: 'ford', slug: 'test-engine', hidden: true }, approval: { id: 'approval-1', approved: true } }] }
const request = (body, options = {}) => new Request(`https://portal.example.test/api/${options.staff ? 'staff' : 'admin'}/assistant`, { method: 'POST', headers: { origin: 'https://portal.example.test', 'content-type': 'application/json', ...options.headers }, body: options.raw ?? JSON.stringify(body) })

test('only Claude Fable 5.2 requests get low effort, drop_block, server-side fallback and Anthropic-only routing', () => {
  const fable = modelConfig.getAdminAssistantProviderOptions('anthropic/claude-fable-5.2')
  assert.equal(fable.anthropic.effort, 'low')
  assert.deepEqual(fable.anthropic.thinking, { type: 'adaptive', blockBinding: { prefixMismatchBehavior: 'drop_block' } })
  assert.equal(fable.anthropic.fallbacks, 'default')
  assert.deepEqual(fable.gateway, { only: ['anthropic'] })
  for (const model of presets.ADMIN_AI_MODEL_PRESETS.map(item => item.model).filter(model => model !== 'anthropic/claude-fable-5.2').concat(['openai/gpt-4o-mini', 'anthropic/claude-fable-5', 'anthropic/claude-fable-5.2-fast'])) assert.equal(modelConfig.getAdminAssistantProviderOptions(model), undefined, model)
})

test('model resolution keeps the trusted deployment default and permits only exact browser presets', t => {
  const previous = process.env.AUAPW_ADMIN_AI_MODEL
  t.after(() => { if (previous === undefined) delete process.env.AUAPW_ADMIN_AI_MODEL; else process.env.AUAPW_ADMIN_AI_MODEL = previous })
  delete process.env.AUAPW_ADMIN_AI_MODEL
  assert.equal(modelConfig.getAdminAssistantModel(), 'openai/gpt-4o-mini')
  process.env.AUAPW_ADMIN_AI_MODEL = 'provider/configured-deployment'
  assert.equal(modelConfig.getAdminAssistantModel('default'), 'provider/configured-deployment')
  for (const preset of presets.ADMIN_AI_MODEL_PRESETS) assert.equal(modelConfig.getAdminAssistantModel(preset.model), preset.model)
  for (const input of ['provider/configured-deployment', 'openai/arbitrary-model', 'anthropic/claude-opus-anything', ' openai/gpt-4o-mini', 'https://attacker.example/model', null, 1, {}, ['default'], '']) assert.throws(() => modelConfig.getAdminAssistantModel(input), modelConfig.AssistantModelSelectionError)
  process.env.AUAPW_ADMIN_AI_MODEL = 'invalid model with spaces'
  assert.equal(modelConfig.getAdminAssistantModel(), 'openai/gpt-4o-mini')
  assert.doesNotMatch(readFileSync('lib/ai/model-presets.ts', 'utf8'), /process\.env|API_KEY|server-only/)
})

function routeFixture(staffMode = false, settings = {}) {
  const actor = staffMode ? { id: 'signed-in-agent', email: 'agent@example.test', name: 'Agent', role: 'sales_agent', accessLevel: 'limited', exp: Date.now() / 1000 + 3600 } : { email: 'owner@example.test', source: 'owner' }
  let session = settings.session === undefined ? actor : settings.session
  const created = [], streams = []
  class StaffAssistantError extends Error { constructor(message, status = 400) { super(message); this.status = status } }
  const normalizeStaffMessages = value => {
    if (!Array.isArray(value) || value.some(message => !['user', 'assistant'].includes(message?.role))) throw new StaffAssistantError('Invalid staff history.')
    return value.map((message, i) => ({ id: `staff-context-${i}`, role: message.role, parts: message.parts.filter(part => part.type === 'text') })).filter(message => message.parts.length)
  }
  const auth = async () => { if (settings.authFailure) throw Error('private-auth-secret'); return session }
  const api = load(`app/api/${staffMode ? 'staff' : 'admin'}/assistant/route.ts`, {
    ai: { createAgentUIStreamResponse: async options => {
      streams.push(options)
      if (settings.providerFailure) throw Error('private-provider-api-key')
      return new Response('mock stream', { headers: options.headers })
    } },
    '@/lib/admin-auth': { getAdminSession: auth }, '@/lib/staff-auth': { getStaffSession: auth },
    '@/lib/staff-provisioning-intent': { getDirectStaffProvisioningIntent: () => undefined },
    '@/lib/admin-assistant': { createAdminAssistant: model => { const agent = { model: modelConfig.getAdminAssistantModel(model), scope: 'admin' }; created.push(agent); return agent } },
    '@/lib/staff-assistant': { StaffAssistantError, normalizeStaffMessages, createStaffAssistant: (staff, dependencies, model) => { assert.equal(dependencies, undefined); const agent = { model: modelConfig.getAdminAssistantModel(model), scope: 'assigned', staff }; created.push(agent); return agent } },
    '@/lib/ai/model-config': modelConfig, '@/lib/ai/assistant-request': requestHelpers,
  })
  return { post: api.POST, created, streams, actor, setSession(value) { session = value } }
}

test('admin and staff endpoints select each allowed model after authentication with no-store and bounded streaming', async () => {
  for (const staff of [false, true]) {
    const fixture = routeFixture(staff)
    for (const model of selections) {
      const response = await fixture.post(request({ model, messages: [question] }, { staff }))
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      assert.equal(fixture.created.at(-1).model, modelConfig.getAdminAssistantModel(model))
      assert.equal(fixture.streams.at(-1).timeout, 45000)
      assert.ok(fixture.streams.at(-1).abortSignal)
      if (staff) assert.equal(fixture.created.at(-1).staff, fixture.actor)
    }
  }
})

test('missing model retains deployment configuration and admin approval history is preserved exactly', async t => {
  const previous = process.env.AUAPW_ADMIN_AI_MODEL
  process.env.AUAPW_ADMIN_AI_MODEL = 'provider/configured-deployment'
  t.after(() => { if (previous === undefined) delete process.env.AUAPW_ADMIN_AI_MODEL; else process.env.AUAPW_ADMIN_AI_MODEL = previous })
  const fixture = routeFixture()
  const response = await fixture.post(request({ id: 'chat-1', trigger: 'submit-message', messages: [question, approval] }))
  assert.equal(response.status, 200)
  assert.equal(fixture.created[0].model, 'provider/configured-deployment')
  assert.deepEqual(fixture.streams[0].uiMessages, [question, approval])
  assert.equal(fixture.streams[0].uiMessages[1].parts[0].approval.approved, true)
})

test('unknown models or browser provider/auth/tool overrides are rejected before creating any agent', async () => {
  for (const staff of [false, true]) {
    const fixture = routeFixture(staff)
    for (const model of ['provider/custom', null, '', 12, { model: 'openai/gpt-4o-mini' }]) assert.equal((await fixture.post(request({ model, messages: [question] }, { staff }))).status, 400)
    for (const extra of [{ actor: 'owner' }, { staffId: 'other', role: 'admin' }, { provider: 'openai', apiKey: 'private-key' }, { tools: ['grantAllAccess'] }, { toolApproval: 'auto' }]) assert.equal((await fixture.post(request({ messages: [question], ...extra }, { staff }))).status, 400)
    assert.equal(fixture.created.length, 0); assert.equal(fixture.streams.length, 0)
  }
})

test('model selection cannot bypass missing sessions, failed authorization or origin checks', async () => {
  for (const staff of [false, true]) {
    const anonymous = routeFixture(staff, { session: null })
    assert.equal((await anonymous.post(request({ model: 'anthropic/claude-sonnet-4.5', messages: [approval] }, { staff, headers: { origin: 'https://attacker.example' } }))).status, 401)
    assert.equal(anonymous.created.length, 0)
    const authFailure = routeFixture(staff, { authFailure: true })
    const failed = await authFailure.post(request({ messages: [question] }, { staff }))
    assert.equal(failed.status, 503); assert.doesNotMatch(await failed.text(), /private-auth-secret/); assert.equal(authFailure.created.length, 0)
    const signedIn = routeFixture(staff)
    assert.equal((await signedIn.post(request({ messages: [question] }, { staff, headers: { origin: 'https://attacker.example' } }))).status, 403)
    assert.equal(signedIn.created.length, 0)
  }
})

test('request bodies are byte-bounded with or without content-length and malformed history never reaches an admin agent', async () => {
  const fixture = routeFixture()
  assert.equal((await fixture.post(request({ messages: [question] }, { headers: { 'content-type': 'text/plain' } }))).status, 415)
  assert.equal((await fixture.post(request(null, { raw: '{bad json' }))).status, 400)
  assert.equal((await fixture.post(request({ messages: [question] }, { headers: { 'content-length': String(256 * 1024 + 1) } }))).status, 413)
  assert.equal((await fixture.post(request({ messages: [{ ...question, parts: [{ type: 'text', text: 'x'.repeat(256 * 1024) }] }] }))).status, 413)
  for (const messages of [[], Array(41).fill(question), [{ ...question, role: 'system' }], [{ ...question, parts: [{ type: 'tool-grantAllAccess' }] }], [{ ...question, role: 'assistant', parts: [{ type: 'file', url: 'https://attacker.example/file', mediaType: 'text/plain' }] }], [{ ...question, parts: [{ type: 'text', text: 'x'.repeat(24001) }] }]]) assert.equal((await fixture.post(request({ messages }))).status, 400)
  assert.equal(fixture.streams.length, 0)
})

test('provider errors are sanitized and admin failures never assert that an approved change was undone', async () => {
  const admin = routeFixture(false, { providerFailure: true })
  const response = await admin.post(request({ model: 'anthropic/claude-haiku-4.5', messages: [question, approval] }))
  assert.equal(response.status, 503)
  const body = await response.text()
  assert.doesNotMatch(body, /private-provider-api-key|No business action was executed/)
  assert.match(body, /Check any saved action status/)
  assert.doesNotMatch(admin.streams[0].onError(new Error('private-stream-secret')), /private-stream-secret/)
})

test('installed SDK transport reads the current model for normal sends and approval resumes without changing history', async () => {
  const sdk = await import('ai'), requests = [], selected = { current: 'default' }
  const transportModule = load('lib/ai/assistant-transport.ts', { ai: sdk })
  const transport = transportModule.createAssistantTransport('/api/admin/assistant', () => selected.current, async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
  })
  const send = async messages => {
    const stream = await transport.sendMessages({ trigger: 'submit-message', chatId: 'chat-1', messageId: undefined, messages, abortSignal: new AbortController().signal })
    await stream.getReader().read()
  }
  await send([question])
  selected.current = 'anthropic/claude-sonnet-4.5'
  await send([question, approval])
  assert.equal(requests[0].body.model, 'default')
  assert.equal(requests[1].body.model, 'anthropic/claude-sonnet-4.5')
  assert.deepEqual(requests[1].body.messages, [question, approval])
  assert.equal(requests[1].url, '/api/admin/assistant')
})

test('installed SDK validates supported approval history before inference without introducing new tools', async () => {
  const sdk = await import('ai'), { z } = require('zod')
  let streamCalls = 0, prompt
  const agent = {
    tools: { setProductHidden: sdk.tool({ inputSchema: z.object({ brand: z.string(), slug: z.string(), hidden: z.boolean() }) }) },
    stream: async options => { streamCalls++; prompt = options.prompt; throw Error('STOP_BEFORE_INFERENCE') },
  }
  await assert.rejects(sdk.createAgentUIStreamResponse({ agent, uiMessages: requestHelpers.validateAdminConversation([question, approval]) }), /STOP_BEFORE_INFERENCE/)
  assert.equal(streamCalls, 1)
  assert.match(JSON.stringify(prompt), /approval-1/)
  const unsupported = { ...approval, parts: [{ ...approval.parts[0], type: 'tool-grantAllAccess' }] }
  await assert.rejects(sdk.createAgentUIStreamResponse({ agent, uiMessages: [question, unsupported] }))
  assert.equal(streamCalls, 1)
})

test('all admin models retain identical tools/approval rules and every staff model preserves server role scope', () => {
  const sdk = { tool: definition => definition, isStepCount: value => value, ToolLoopAgent: class { constructor(options) { Object.assign(this, options) } } }
  const clientPolicy = name => load(`lib/${name}.ts`, { '@/lib/staff-access': load('lib/staff-access.ts') })
  const dependencies = {
    'server-only': {}, ai: sdk, '@/lib/ai/model-config': modelConfig,
    '@/lib/admin-workflows': load('lib/admin-workflows.ts'), '@/lib/admin-command-policy': clientPolicy('admin-command-policy'),
    '@/lib/crm-policy': clientPolicy('crm-policy'), '@/lib/marketing-policy': clientPolicy('marketing-policy'),
    '@/lib/parts-assistant-tools': { createPartsAssistantTools: () => ({}) },
    '@/lib/knowledge-assistant-tools': { createKnowledgeWorkspaceTools: () => ({}), createKnowledgeAdminTools: () => ({}) },
    '@/lib/operations-assistant-tools': { createOperationsAssistantTools: () => ({}) },
    '@/lib/admin-analytics-tools': { createAnalyticsAssistantTools: () => ({}) },
    '@/lib/content-crm-assistant-tools': { createContentCrmAssistantTools: () => ({}) },
    '@/lib/staff-provisioning-tools': { createStaffProvisioningTools: () => ({}) },
    '@/lib/staff-access': load('lib/staff-access.ts'),
  }
  const fallback = name => name.startsWith('@/') || name === 'next/cache' ? {} : require(name)
  const admin = load('lib/admin-assistant.ts', dependencies, fallback)
  const staffModule = load('lib/staff-assistant.ts', dependencies, fallback)
  const baseline = admin.createAdminAssistant('default')
  for (const model of selections) {
    const agent = admin.createAdminAssistant(model)
    assert.equal(agent.model, modelConfig.getAdminAssistantModel(model))
    assert.equal(agent.tools, baseline.tools)
    assert.deepEqual(agent.toolApproval, { bulkExcludeFromGoogle: 'user-approval', setProductHidden: 'user-approval' })
    assert.equal(agent.stopWhen, 12)
    for (const role of ['sales_agent', 'support_team', 'buying_team', 'finance_team', 'developer_team']) {
      const actor = { id: 'real-staff', email: 'staff@example.test', role, exp: Date.now() / 1000 + 3600 }
      const scoped = staffModule.createStaffAssistant(actor, { database: { query: () => assert.fail('Factory must not query records') }, session: async () => actor }, model)
      assert.equal(scoped.model, modelConfig.getAdminAssistantModel(model))
      assert.equal(scoped.tools.prepareStaffCreation, undefined)
      assert.equal(scoped.tools.decideAdminCommand, undefined)
      assert.equal(scoped.activeTools.includes('getMyWorkload'), ['sales_agent', 'support_team'].includes(role))
      assert.equal(scoped.stopWhen, 6)
    }
  }
  assert.throws(() => admin.createAdminAssistant('attacker/arbitrary'), modelConfig.AssistantModelSelectionError)
})

const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(value => nodes(value, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function content(tree) {
  if (Array.isArray(tree)) return tree.map(content).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? content(tree.props?.children) : String(tree)
}
function panelFixture(staffRole, error) {
  const slots = [], sends = [], transports = []
  let cursor = 0, status = 'ready'
  const react = {
    useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = typeof value === 'function' ? value() : value; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(value) { const i = cursor++; slots[i] ??= { current: value }; return slots[i] },
    useId() { const i = cursor++; slots[i] ??= `id-${i}`; return slots[i] },
  }
  const dependencies = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@ai-sdk/react': { useChat: options => { transports.push(options.transport); return { messages: [], sendMessage: async value => sends.push({ value, model: options.transport.body().model }), addToolApprovalResponse() {}, status, error } } },
    ai: { lastAssistantMessageIsCompleteWithApprovalResponses() {} },
    'next/link': { __esModule: true, default: 'Link' }, 'lucide-react': new Proxy({}, { get: (_, property) => String(property) }),
    '@/lib/admin-workflows': { BUSINESS_WORKFLOWS: [] }, '@/lib/admin-command-policy': { ADMIN_DEPARTMENTS: [] }, '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') },
    '@/lib/ai/model-presets': presets, '@/lib/ai/assistant-transport': { createAssistantTransport: (api, getModel) => ({ api, body: () => ({ model: getModel() }) }) },
    '@/components/admin/assistant-quick-invite': { AssistantQuickInvite: 'AssistantQuickInvite', StaffProvisioningToolCard: 'StaffProvisioningToolCard' },
      '@/components/knowledge/knowledge-chat': { KnowledgeChatShortcuts: 'KnowledgeChatShortcuts', KnowledgeToolEvidence: 'KnowledgeToolEvidence' },
    '@/components/admin/assistant-quick-invite-client': { isStaffProvisioningResult: () => false },
    '@/lib/staff-provisioning-policy': load('lib/staff-provisioning-policy.ts', { '@/lib/staff-access': load('lib/staff-access.ts') }),
  }
  const panel = load('components/admin/assistant-panel.tsx', dependencies)
  const render = (contextPrompt = 'Read the exact published article article-1 before answering.') => { cursor = 0; return panel.AssistantPanel({ staffRole, contextPrompt }) }
  const modelSelect = tree => { const label = nodes(tree, 'label').find(item => content(item) === 'Assistant mode'); return nodes(tree, 'select').find(item => item.props.id === label.props.htmlFor) }
  return { render, modelSelect, sends, transports, setStatus(value) { status = value } }
}

test('embedded selector changes the stable request ref for both roles and refuses changes while streaming', () => {
  for (const staffRole of [undefined, 'sales_agent']) {
    const ui = panelFixture(staffRole), initial = ui.render(), transport = ui.transports[0]
    const select = ui.modelSelect(initial)
    assert.deepEqual(nodes(select, 'option').map(option => option.props.value), selections)
    select.props.onChange({ target: { value: 'anthropic/claude-haiku-4.5' } })
    assert.equal(transport.body().model, 'anthropic/claude-haiku-4.5')
    assert.equal(ui.modelSelect(ui.render()).props.value, 'anthropic/claude-haiku-4.5')
    assert.equal(transport.api, staffRole ? '/api/staff/assistant' : '/api/admin/assistant')
    ui.setStatus('streaming')
    const busy = ui.modelSelect(ui.render()); assert.equal(busy.props.disabled, true)
    busy.props.onChange({ target: { value: 'openai/gpt-4o-mini' } })
    assert.equal(transport.body().model, 'anthropic/claude-haiku-4.5')
    ui.setStatus('ready')
    ui.modelSelect(ui.render()).props.onChange({ target: { value: 'unknown/provider' } })
    assert.equal(transport.body().model, 'anthropic/claude-haiku-4.5')
    assert.match(content(initial), /configured company service connection/)
    assert.doesNotMatch(content(initial), /ChatGPT|Claude|OpenAI|Anthropic|GPT-/)
  }
})

test('record context remains an editable bounded draft with no automatic model request or external tab', () => {
  const ui = panelFixture(), tree = ui.render('x'.repeat(7000))
  assert.equal(ui.sends.length, 0)
  nodes(tree, 'button').find(button => content(button) === 'Ask about this record').props.onClick()
  const after = ui.render()
  assert.equal(nodes(after, 'textarea')[0].props.value.length, 6000)
  assert.equal(ui.sends.length, 0)
  assert.equal([...nodes(after, 'a'), ...nodes(after, 'Link')].filter(link => link.props.target === '_blank').length, 0)
})

test('only administrator panels expose email-only creation and configuration links', () => {
  const admin = panelFixture(), tree = admin.render()
  assert.equal(nodes(tree, 'AssistantQuickInvite').length, 1)
  assert.match(content(tree), /Create user by email/)
  assert.ok(nodes(tree, 'Link').some(link => link.props.href === '/admin/settings#env-heading'))
  assert.equal(admin.sends.length, 0, 'opening the assistant does not create a user or send a model request')
  admin.setStatus('streaming')
  assert.equal(nodes(admin.render(), 'AssistantQuickInvite')[0].props.disabled, true)
  for (const role of ['sales_agent', 'support_team', 'buying_team', 'finance_team', 'developer_team']) {
    const staff = panelFixture(role), view = staff.render()
    assert.equal(nodes(view, 'AssistantQuickInvite').length, 0)
    assert.equal(nodes(view, 'Link').filter(link => link.props.href.startsWith('/admin/')).length, 0)
    assert.equal(staff.transports[0].api, '/api/staff/assistant')
  }
})

test('provider errors give role-appropriate next steps without implying a failed action was undone', () => {
  const error = new Error(JSON.stringify({ error: 'The assistant is unavailable.' }))
  const admin = panelFixture(undefined, error).render()
  assert.match(content(admin), /Check the status of any saved action before repeating it/)
  assert.ok(nodes(admin, 'Link').some(link => link.props.href === '/admin/team'))
  const support = panelFixture('support_team', error).render()
  assert.match(content(support), /Ask an administrator to check the server AI connection/)
  assert.equal(nodes(support, 'Link').filter(link => link.props.href.startsWith('/admin/')).length, 0)
})
