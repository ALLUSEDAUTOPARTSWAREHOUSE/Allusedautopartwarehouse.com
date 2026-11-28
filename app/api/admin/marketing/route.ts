import { isSameOriginRequest } from '@/lib/request-origin'
import { getAdminSession } from '@/lib/admin-auth'
import { MarketingError, marketingFinance } from '@/lib/marketing-finance'
import { marketingActionSchema } from '@/lib/marketing-policy'

export const runtime = 'nodejs'
export const maxDuration = 120
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
function failure(error: unknown) {
  return Response.json({ error: error instanceof MarketingError ? error.message : 'Marketing operation could not be confirmed. Refresh its saved status before retrying.', code: error instanceof MarketingError ? error.code : 'UNAVAILABLE' }, { status: error instanceof MarketingError ? error.status : 503, headers })
}
export async function GET(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    const query = new URL(request.url).searchParams
    if ([...query.keys()].some(key => !['from', 'to', 'page'].includes(key)) || ['from', 'to', 'page'].some(key => query.getAll(key).length > 1)) return Response.json({ error: 'Unsupported report filter.' }, { status: 400, headers })
    const today = new Date(), to = query.get('to') || today.toISOString().slice(0, 10), from = query.get('from') || new Date(today.getTime() - 29 * 86400000).toISOString().slice(0, 10)
    return Response.json(await marketingFinance.getOverview({ from, to, page: query.has('page') ? Number(query.get('page')) : 1 }), { headers })
  } catch (error) { return failure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
    if (!isSameOriginRequest(request)) return Response.json({ error: 'Invalid origin' }, { status: 403, headers })
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return Response.json({ error: 'Send a JSON request.' }, { status: 415, headers })
    if (Number(request.headers.get('content-length')) > 8192) return Response.json({ error: 'Request is too large.' }, { status: 413, headers })
    const reader = request.body?.getReader(), decoder = new TextDecoder()
    let raw = '', bytes = 0
    if (reader) for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 8192) { await reader.cancel(); return Response.json({ error: 'Request is too large.' }, { status: 413, headers }) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let input: unknown
    try { input = JSON.parse(raw) } catch { return Response.json({ error: 'Invalid JSON.' }, { status: 400, headers }) }
    const parsed = marketingActionSchema.safeParse(input)
    if (!parsed.success) return Response.json({ error: 'The marketing request contains invalid or unsupported fields.' }, { status: 400, headers })
    const value = parsed.data
    let result
    if (value.action === 'record_entry') { const { action: _action, ...entry } = value; result = await marketingFinance.recordEntry(entry) }
    else if (value.action === 'prepare_budget') { const { action: _action, ...budget } = value; result = await marketingFinance.prepareBudget(budget) }
    else if (value.action === 'decide_budget') result = await marketingFinance.decideBudget(value.proposalId, value.decision)
    else if (value.action === 'reconcile_budget') result = await marketingFinance.reconcileBudget(value.proposalId)
    else if (value.action === 'sync_spend') result = await marketingFinance.syncSpend(value.platform, value.from, value.to)
    else result = await marketingFinance.setAutoSync(value.platform, value.enabled)
    return Response.json(result, { headers })
  } catch (error) { return failure(error) }
}
