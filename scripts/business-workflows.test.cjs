const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const read = path => readFileSync(path, 'utf8')
const moduleOutput = ts.transpileModule(read('lib/admin-workflows.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const loaded = { exports: {} }
new Function('module', 'exports', moduleOutput)(loaded, loaded.exports)
const workflows = loaded.exports.BUSINESS_WORKFLOWS
const policyOutput = ts.transpileModule(read('lib/admin-command-policy.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const policyModule = { exports: {} }
const accessOutput = ts.transpileModule(read('lib/staff-access.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const accessModule = { exports: {} }
new Function('require', 'module', 'exports', accessOutput)(require, accessModule, accessModule.exports)
new Function('require', 'module', 'exports', policyOutput)(name => name === '@/lib/staff-access' ? accessModule.exports : require(name), policyModule, policyModule.exports)
const commandPolicy = policyModule.exports
function loadClientPolicy(path) {
  const output = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(require, module, module.exports)
  return module.exports
}
const crmPolicy = loadClientPolicy('lib/crm-policy.ts')
const marketingPolicy = loadClientPolicy('lib/marketing-policy.ts')

test('five distinct workflows provide actionable prompts and evidence boundaries', () => {
  assert.deepEqual(workflows.map(item => item.id), ['marketing', 'audit', 'data', 'product', 'sales'])
  for (const item of workflows) {
    assert.ok(item.prompt.length > 60)
    assert.ok(item.instructions.length > 150)
  }
  assert.match(workflows[0].instructions, /Never publish or send/)
  assert.match(workflows[1].instructions, /mark unverified/)
  assert.match(workflows[2].instructions, /Do not execute arbitrary SQL/)
  assert.match(workflows[3].instructions, /acceptance criteria/)
  assert.match(workflows[4].instructions, /Do not send, book or update customer records/)
})
test('assistant loads server-side workflow guidance without bypassing write approvals', () => {
  const source = read('lib/admin-assistant.ts')
  assert.match(source, /getWorkflowGuide: tool\(/)
  assert.match(source, /getBusinessMetrics: tool\(/)
  assert.match(source, /unavailableSections/)
  assert.match(source, /bulkExcludeFromGoogle: "user-approval"/)
  assert.match(source, /setProductHidden: "user-approval"/)
  assert.match(source, /first load getWorkflowGuide/)
})
test('workflow entry points draft editable prompts and remain disabled while streaming', () => {
  const source = read('components/admin/assistant-panel.tsx')
  assert.match(source, /aria-label="Business workflows"/)
  assert.match(source, /disabled=\{busy\}/)
  assert.match(source, /draftSuggestion\(workflow.prompt\)/)
  assert.match(source, /function draftSuggestion\(text: string\)\s*\{\s*setInput\(text\)/)
  assert.match(source, /void submit\(input\)/)
  assert.match(read('app/admin/ai-workflows/page.tsx'), /AssistantPanel layout="full"/)
})

function tools(getDashboardMetrics, overrides = {}) {
  const output = ts.transpileModule(read('lib/admin-assistant.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  const dependencies = {
    '@/lib/admin-workflows': { BUSINESS_WORKFLOWS: workflows },
    '@/lib/ai/model-config': { getAdminAssistantModel: () => 'test-model', getAdminAssistantProviderOptions: () => undefined },
    '@/lib/admin-command-policy': commandPolicy,
    '@/lib/crm-policy': crmPolicy,
    '@/lib/marketing-policy': marketingPolicy,
    '@/lib/admin-auth': { getAdminSession: async () => ({ email: 'admin@example.com' }) },
    '@/lib/admin-metrics': { getDashboardMetrics },
    '@/lib/parts-assistant-tools': { createPartsAssistantTools: () => ({}) },
    '@/lib/knowledge-assistant-tools': { createKnowledgeWorkspaceTools: () => ({}), createKnowledgeAdminTools: () => ({}) },
    '@/lib/operations-assistant-tools': { createOperationsAssistantTools: () => ({}) },
    '@/lib/admin-analytics-tools': { createAnalyticsAssistantTools: () => ({}) },
    '@/lib/content-crm-assistant-tools': { createContentCrmAssistantTools: () => ({}) },
    '@/lib/staff-provisioning-tools': { createStaffProvisioningTools: () => ({}) },
    ai: { tool: definition => definition, isStepCount: () => null, ToolLoopAgent: class { constructor(config) { Object.assign(this, config) } } },
    zod: { z: require('zod').z },
    ...overrides,
  }
  new Function('require', 'module', 'exports', output)(name => dependencies[name] || {}, module, module.exports)
  return module.exports.adminAssistant.tools
}
test('guide tool returns the selected workflow and rejects unknown ids', async () => {
  const guide = tools().getWorkflowGuide
  for (const workflow of workflows) assert.deepEqual(await guide.execute({ workflow: workflow.id }), workflow)
  assert.equal(guide.inputSchema.safeParse({ workflow: 'execute-shell' }).success, false)
})
test('metrics tool omits customer records and raw database errors', async () => {
  const metrics = tools(async () => ({
    generatedAt: '2026-10-18T17:00:00Z', timeZone: 'America/Chicago',
    last30: { revenue: 0 }, recentOrders: [{ customerName: 'Private' }], recentQuotes: [{ name: 'Private' }],
    errors: [{ section: 'Orders', message: 'database connection secret' }],
  }))
  const result = await metrics.getBusinessMetrics.execute({})
  assert.deepEqual(result.unavailableSections, ['Orders'])
  assert.equal(result.timeZone, 'America/Chicago')
  assert.equal(result.sourceUrl, '/admin/dashboard')
  assert.doesNotMatch(JSON.stringify(result), /Private|connection secret|recentOrders|recentQuotes/)
  assert.match(result.note, /do not report them as genuine totals/)
})
test('metrics tool reports unavailable instead of fabricated success', async () => {
  const result = await tools(async () => { throw Error('secret') }).getBusinessMetrics.execute({})
  assert.equal(result.available, false)
  assert.ok(result.checkedAt)
  assert.doesNotMatch(JSON.stringify(result), /secret/)
})

test('recorded work tool returns source evidence and omits freeform notes and internal actor identifiers', async () => {
  const report = {
    checkedAt: '2026-11-28T12:00:00Z', sourceUrl: '/admin/activity', scope: 'All recorded dashboard activity',
    summary: { events: 9, opens: 6, saved_changes: 1, measurement_started_at: '2026-11-28T10:00:00Z', private: 'hidden-summary' },
    byAgent: [{ actor_id: 'private-agent-id', actor_name: 'Agent A', actor_role: 'sales_agent', opens: 6, confirmed: 1, unable: 0, follow_up: 1, last_activity: '2026-11-28T11:00:00Z' }],
    events: [{ actor_id: 'private-agent-id', actor_name: 'Agent A', actor_role: 'sales_agent', record_type: 'quote', record_id: 'lead_123', action: 'outcome_reported', outcome: 'confirmed', source_status: 'new', created_at: '2026-11-28T11:00:00Z', note: 'private-note' }],
    limits: { events: 200, agents: 100 }, note: 'Reported outcomes are not proof of payment. Events before enablement are not reconstructed.',
  }
  const result = await tools(undefined, { '@/lib/record-activity': { getRecordActivityReport: async () => report } }).getRecordedWorkReport.execute({})
  assert.equal(result.available, true)
  assert.equal(result.sourceUrl, '/admin/activity')
  assert.equal(result.summary.measurementStartedAt, '2026-11-28T10:00:00Z')
  assert.equal(result.events[0].recordId, 'lead_123')
  assert.equal(result.events[0].sourceStatus, 'new')
  assert.equal(result.byAgent[0].confirmed, 1)
  assert.deepEqual(result.limits, { events: 200, agents: 100 })
  assert.doesNotMatch(JSON.stringify(result), /private-agent-id|private-note|hidden-summary/)
})

test('recorded work tool requires admin authorization and reports storage failure without fake totals', async () => {
  let reads = 0
  const dependencies = { '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/record-activity': { getRecordActivityReport: async () => { reads++; throw Error('database-secret') } } }
  await assert.rejects(tools(undefined, dependencies).getRecordedWorkReport.execute({}), /Administrator sign-in/)
  assert.equal(reads, 0)
  dependencies['@/lib/admin-auth'].getAdminSession = async () => ({ email: 'admin@example.com' })
  const result = await tools(undefined, dependencies).getRecordedWorkReport.execute({})
  assert.equal(result.available, false)
  assert.ok(result.checkedAt)
  assert.equal(result.summary, undefined)
  assert.doesNotMatch(JSON.stringify(result), /database-secret/)
})

test('native workspace guides name connected read tools without granting execution capabilities', async () => {
  const assistant = tools()
  const expected = { crm: 'getCrmWorkReport', marketing: 'getMarketingFinanceReport', communications: 'getCommunicationsReport', fulfillment: 'getShipmentAutomationReport' }
  for (const [department, tool] of Object.entries(expected)) {
    assert.equal(commandPolicy.departmentSchema.safeParse(department).success, true)
    const guide = await assistant.getDepartmentGuide.execute({ department })
    assert.ok(guide.tools.includes(tool))
    assert.match(guide.approvalPolicy, /cannot approve stored commands/)
    assert.match(read('components/admin/assistant-panel.tsx'), new RegExp(`${tool}:`))
  }
  for (const name of ['syncSpend', 'prepareBudget', 'decideBudget', 'reconcileBudget', 'setAutoSync', 'setAutomaticEmail', 'processShipmentOutbox', 'saveShipment', 'createCrmItem', 'updateCrmItem', 'sendEmail']) assert.equal(assistant[name], undefined)
  assert.match(workflows[0].instructions, /getMarketingFinanceReport/)
  assert.doesNotMatch(workflows[0].instructions, /external marketing analytics are not connected/)
  assert.match(workflows[4].instructions, /Native CRM tasks and pipeline are connected/)
})

test('CRM tool preserves global totals and precise source references while bounding and minimizing tasks', async () => {
  let query
  const report = {
    checkedAt: '2026-11-28T12:00:00Z', summary: { contacts: 40, leads: 50, orders: 60, openTasks: 8, overdueTasks: 3, note: 'private-summary' },
    pipeline: [{ status: 'new', count: 5, private: 'private-pipeline' }],
    items: Array.from({ length: 4 }, (_, index) => ({ id: `task-${index}`, status: 'open', dueAt: '2026-11-29T12:00:00Z', ownerId: 'staff-1', ownerName: 'private-name', contactKey: 'private-contact', title: 'private-title', sourceType: 'quote', sourceId: String(index), sourceUrl: `/admin/quotes?recordId=${index}`, createdAt: '2026-11-28T10:00:00Z', updatedAt: '2026-11-28T11:00:00Z', completedAt: null, token: 'private-token' })),
    pagination: { total: 8, hasMore: true },
  }
  const tool = tools(undefined, { '@/lib/crm': { getCrmSnapshot: async input => { query = input; return report } } }).getCrmWorkReport
  const result = await tool.execute({ status: 'open', limit: 2 })
  assert.deepEqual(query, { view: 'tasks', page: 1, pageSize: 2, status: 'open' })
  assert.equal(result.checkedAt, report.checkedAt)
  assert.equal(result.sourceUrl, '/admin/crm')
  assert.equal(result.summary.openTasks, 8)
  assert.equal(result.tasks.length, 2)
  assert.equal(result.tasks[1].sourceUrl, '/admin/quotes?recordId=1')
  assert.equal(result.tasks[0].ownerId, 'staff-1')
  assert.deepEqual(result.taskSample, { status: 'open', limit: 2, returned: 2, totalMatching: 8, hasMore: true })
  assert.doesNotMatch(JSON.stringify(result), /private-/)
  assert.equal(tool.inputSchema.safeParse({ limit: 51 }).success, false)
  assert.equal(tool.inputSchema.safeParse({ status: 'delete_all' }).success, false)
})

test('marketing tool reads stored exact decimal totals and freshness without provider mutations or private ledger text', async () => {
  let query, reads = 0
  const forbidden = () => { throw Error('Unexpected provider or mutation call') }
  const service = { getOverview: async range => {
    reads++; query = range
    return {
      checkedAt: '2026-11-28T12:00:00Z', range, totalEntries: 31,
      totals: [{ currency: 'USD', investmentsRecorded: '1000.00', manualExpenses: '22.00', syncedAdSpend: '12.000001', secret: 'private-totals' }, { currency: 'CAD', investmentsRecorded: '3.00', manualExpenses: '0.00', syncedAdSpend: '0.00' }],
      entries: [{ description: 'private-invoice', reference: 'private-reference' }],
      providers: [{ platform: 'google_ads', configured: true, accountId: '123', autoSync: false, lastSyncAt: '2026-11-27T10:00:00Z', lastSyncStatus: 'completed', dashboardUrl: 'https://ads.google.com/', credentials: [{ value: 'private-api-key' }], lastSyncMessage: 'private-provider-message' }],
      spend: Array.from({ length: 24 }, () => ({ platform: 'google_ads', accountId: '123', day: range.from, currency: 'USD', amount: '12.000001', timeZone: 'America/Chicago', syncedAt: '2026-11-27T10:00:00Z', note: 'private-spend' })), proposals: [{ actorEmail: 'private-email' }],
    }
  }, syncSpend: forbidden, prepareBudget: forbidden, decideBudget: forbidden, setAutoSync: forbidden }
  const tool = tools(undefined, { '@/lib/marketing-finance': { marketingFinance: service } }).getMarketingFinanceReport
  const range = { from: '2026-11-01', to: '2026-11-28' }
  const result = await tool.execute(range)
  assert.equal(reads, 1)
  assert.deepEqual(query, range)
  assert.equal(result.totals[0].syncedAdSpend, '12.000001')
  assert.deepEqual(result.totals.map(row => row.currency), ['USD', 'CAD'])
  assert.equal(result.spendSample.length, 20)
  assert.equal(result.providers[0].lastSyncAt, '2026-11-27T10:00:00Z')
  assert.equal(result.spendSample[0].timeZone, 'America/Chicago')
  assert.equal(result.sourceUrl, '/admin/marketing')
  assert.match(result.note, /cannot establish zero provider spend/)
  assert.doesNotMatch(JSON.stringify(result), /private-/)
  assert.equal(tool.inputSchema.safeParse({ from: '2026-10-01', to: '2026-11-28' }).success, false)
  assert.equal(tool.inputSchema.safeParse({ ...range, approve: true }).success, false)
})

const communicationsConfig = {
  checkedAt: '2026-11-28T12:00:00Z',
  justcall: { configured: true, credentials: [{ value: 'private-call-key' }] },
  email: { provider: 'Resend', configured: true, senderMode: 'custom', receivingEnabled: true, sender: 'private-sender', credentials: [{ value: 'private-email-key' }] },
}
test('communications configuration tool reads presence only and omits identity and credentials', async () => {
  let reads = 0
  const report = await tools(undefined, { '@/lib/admin-communications': { getCommunicationsConfiguration: async () => communicationsConfig, readCommunicationsIndex: async () => { reads++; throw Error('Should not fetch') } } }).getCommunicationsReport.execute({ section: 'configuration' })
  assert.equal(reads, 0)
  assert.equal(report.available, true)
  assert.equal(report.configuration.justcall.configured, true)
  assert.match(report.configuration.note, /no provider connection/)
  assert.doesNotMatch(JSON.stringify(report), /private-/)
})

test('communications tool projects call/email/domain pages without customer content or delivery claims', async () => {
  let input
  const examples = {
    calls: { id: 'call-1', dateTimeUtc: '2026-11-28T10:00:00Z', direction: 'outgoing', outcome: 'answered', durationSeconds: 45, contactNumber: 'private-phone', contactName: 'private-name', agentId: 'private-agent', disposition: 'private-note', recordingUrl: 'private-recording' },
    sent: { id: 'mail-1', createdAt: '2026-11-28T11:00:00Z', lastEvent: 'sent', from: 'private-from', to: ['private-to'], subject: 'private-subject', body: 'private-body' },
    received: { id: 'mail-2', createdAt: '2026-11-28T11:00:00Z', lastEvent: 'received', subject: 'private-subject' },
    domains: { id: 'domain-1', status: 'verified', sending: 'enabled', receiving: 'enabled', matchesSender: true, name: 'private-domain', dnsRecords: ['private-dns'] },
  }
  const assistant = tools(undefined, { '@/lib/admin-communications': {
    getCommunicationsConfiguration: async () => communicationsConfig,
    readCommunicationsIndex: async value => { input = value; return { section: value.section, status: 'ready', checkedAt: '2026-11-28T12:10:00Z', sourceUrl: 'https://provider.example/', items: Array.from({ length: 24 }, () => examples[value.section]), pageSize: 20, hasMore: true, nextCursor: 'next-safe-id', message: 'private-message' } },
  } })
  for (const section of Object.keys(examples)) {
    const result = await assistant.getCommunicationsReport.execute({ section, cursor: 'safe-id' })
    assert.deepEqual(input, { section, cursor: 'safe-id' })
    assert.equal(result.available, true)
    assert.equal(result.checkedAt, '2026-11-28T12:10:00Z')
    assert.equal(result.items.length, 20)
    assert.equal(result.sample.hasMore, true)
    assert.equal(result.providerSourceUrl, 'https://provider.example/')
    assert.equal(result.items[0].id, examples[section].id)
    assert.doesNotMatch(JSON.stringify(result), /private-/)
    assert.match(result.note, /not a historical total/)
    assert.match(result.note, /does not prove an individual message was delivered/)
  }
})

test('communications missing/disabled/failed indexes remain unavailable with null counts and no error details', async () => {
  for (const status of ['not_configured', 'not_enabled', 'forbidden', 'rate_limited', 'unavailable']) {
    const result = await tools(undefined, { '@/lib/admin-communications': {
      getCommunicationsConfiguration: async () => communicationsConfig,
      readCommunicationsIndex: async () => ({ section: 'received', status, checkedAt: '2026-11-28T12:00:00Z', items: null, pageSize: 20, hasMore: null, nextCursor: null, sourceUrl: 'https://resend.com/emails', message: 'private-provider-error' }),
    } }).getCommunicationsReport.execute({ section: 'received' })
    assert.equal(result.available, false)
    assert.equal(result.status, status)
    assert.equal(result.items, null)
    assert.equal(result.sample.returned, null)
    assert.doesNotMatch(JSON.stringify(result), /private-provider-error/)
  }
})

test('shipment automation report returns actual outbox states and order links without send snapshots or tokens', async () => {
  let reads = 0
  const result = await tools(undefined, { '@/lib/fulfillment': {
    getFulfillmentOverview: async () => {
      reads++
      return {
        automaticEmail: false, configuration: { ready: true, cronConfigured: true, sender: 'private-sender', origin: 'private-origin' },
        totals: [{ status: 'accepted', count: 7, raw: 'private-total' }, { status: 'needs_review', count: 2 }],
        jobs: Array.from({ length: 25 }, (_, index) => ({ id: `job-${index}`, order_id: `order/${index}`, ordernumber: `A-${index}`, status: 'accepted', attempts: 1, created_at: new Date('2026-11-28T10:00:00Z'), updated_at: '2026-11-28T11:00:00Z', provider_id: 'private-provider-id', snapshot: { recipient: 'private-recipient', orderUrl: 'private-token' } })), jobLimit: 50,
      }
    }, processShipmentOutbox: () => { throw Error('Unexpected send') },
  } }).getShipmentAutomationReport.execute({})
  assert.equal(reads, 1)
  assert.equal(result.automaticEmail, false)
  assert.equal(result.jobs.length, 20)
  assert.equal(result.totals[0].count, 7)
  assert.equal(result.jobs[0].createdAt, '2026-11-28T10:00:00.000Z')
  assert.equal(result.jobs[0].sourceUrl, '/admin/orders?recordId=order%2F0')
  assert.equal(result.sourceUrl, '/admin/fulfillment')
  assert.match(result.note, /does not prove inbox delivery/)
  assert.match(result.note, /staff reports, not a carrier-event feed/)
  assert.doesNotMatch(JSON.stringify(result), /private-/)
})

test('all new reports authorize before any read and fail closed when identity lookup itself fails', async () => {
  let reads = 0
  const called = async () => { reads++; throw Error('private-data') }
  const dependencies = {
    '@/lib/admin-auth': { getAdminSession: async () => null },
    '@/lib/crm': { getCrmSnapshot: called }, '@/lib/marketing-finance': { marketingFinance: { getOverview: called } },
    '@/lib/admin-communications': { getCommunicationsConfiguration: called, readCommunicationsIndex: called },
    '@/lib/fulfillment': { getFulfillmentOverview: called },
    '@/lib/work-routing': { getRoutingOverview: called },
  }
  const entries = [['getCrmWorkReport', { limit: 25 }], ['getMarketingFinanceReport', { from: '2026-11-01', to: '2026-11-28' }], ['getCommunicationsReport', { section: 'calls' }], ['getShipmentAutomationReport', {}], ['getWorkRoutingReport', {}]]
  for (const [name, input] of entries) await assert.rejects(tools(undefined, dependencies)[name].execute(input), /Administrator sign-in/)
  assert.equal(reads, 0)
  dependencies['@/lib/admin-auth'].getAdminSession = async () => { throw Error('private-auth-connection') }
  for (const [name, input] of entries) await assert.rejects(tools(undefined, dependencies)[name].execute(input), error => error.message === 'Administrator authorization could not be verified.')
  assert.equal(reads, 0)
})

test('routing evidence preserves actual availability and workload without browser identifiers or productivity conclusions', async () => {
  const report = { checkedAt: '2026-11-28T12:00:00Z', settings: { enabled: true, updatedAt: '2026-11-28T11:00:00Z' }, eligibleUsers: { sales: 1, support: 0 }, backlog: { orders: 2, quotes: 3, chats: 4 },
    staff: [{ id: 'private-staff-id', name: 'Agent A', email: 'private-email', role: 'sales_agent', status: 'active', availability: 'available', eligible: true, reason: 'available', lastHeartbeatAt: '2026-11-28T11:59:50Z', lastInteractionAt: '2026-11-28T11:59:45Z', assignments: { orders: 2, quotes: 1, chats: 0 }, tabId: 'private-tab-id' }],
    recentAssignments: [{ id: 'private-audit-id', recordType: 'quote', recordId: '42', staffId: 'private-staff-id', staffName: 'Agent A', assignedAt: '2026-11-28T11:59:51Z', sourceUrl: '/admin/quotes?recordId=42' }],
    limits: { staff: 500, staffTotal: 501, staffTruncated: true, assignments: 50, sweep: 20 }, note: 'Browser-reported presence is not proof of productivity.',
  }
  let reads = 0
  const tool = tools(undefined, { '@/lib/work-routing': { getRoutingOverview: async () => { reads++; return report } } }).getWorkRoutingReport
  const result = await tool.execute({})
  assert.equal(reads, 1)
  assert.equal(result.sourceUrl, '/admin/work-routing')
  assert.deepEqual(result.backlog, report.backlog)
  assert.deepEqual(result.eligibleUsers, { sales: 1, support: 0 })
  assert.equal(result.staff[0].lastHeartbeatAt, '2026-11-28T11:59:50Z')
  assert.equal(result.recentAssignments[0].sourceUrl, '/admin/quotes?recordId=42')
  assert.equal(result.limits.staffTruncated, true)
  assert.doesNotMatch(JSON.stringify(result), /private-/)
  assert.equal(tool.inputSchema.safeParse({ enabled: true }).success, false)
})

test('all new report service failures return unavailable without fabricated totals or raw storage/provider errors', async () => {
  const failed = async () => { throw Error('private-provider-db-secret') }
  const dependencies = {
    '@/lib/crm': { getCrmSnapshot: failed }, '@/lib/marketing-finance': { marketingFinance: { getOverview: failed } },
    '@/lib/admin-communications': { getCommunicationsConfiguration: failed, readCommunicationsIndex: failed },
    '@/lib/fulfillment': { getFulfillmentOverview: failed },
    '@/lib/work-routing': { getRoutingOverview: failed },
  }
  const entries = [['getCrmWorkReport', { limit: 25 }, '/admin/crm'], ['getMarketingFinanceReport', { from: '2026-11-01', to: '2026-11-28' }, '/admin/marketing'], ['getCommunicationsReport', { section: 'calls' }, '/admin/communications'], ['getShipmentAutomationReport', {}, '/admin/fulfillment'], ['getWorkRoutingReport', {}, '/admin/work-routing']]
  for (const [name, input, sourceUrl] of entries) {
    const result = await tools(undefined, dependencies)[name].execute(input)
    assert.equal(result.available, false)
    assert.equal(result.sourceUrl, sourceUrl)
    assert.ok(result.checkedAt)
    assert.equal(result.totals, undefined)
    assert.equal(result.items, undefined)
    assert.equal(result.summary, undefined)
    assert.doesNotMatch(JSON.stringify(result), /private-provider-db-secret/)
  }
})
