import { AnalyticsError, analyticsErrorResponse, analyticsResponseHeaders, getAnalyticsReport } from '@/lib/admin-analytics'
import { requirePortalEmployee } from '@/lib/portal-employee'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  try {
    await requirePortalEmployee(true)
    const params = new URL(request.url).searchParams
    if ([...params.keys()].some(key => key !== 'days') || params.getAll('days').length > 1) throw new AnalyticsError('Only one supported days filter is accepted.')
    return Response.json(await getAnalyticsReport(Object.fromEntries(params)), { headers: analyticsResponseHeaders })
  } catch (error) { return analyticsErrorResponse(error) }
}
