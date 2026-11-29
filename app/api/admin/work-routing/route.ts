import { getRoutingOverview, runAdminRoutingSweep, setRoutingSettings, WorkRoutingError } from '@/lib/work-routing'
import { readWorkRoutingJson, workRoutingFailure, workRoutingHeaders } from '@/lib/work-routing-http'
import { scheduleWorkRouting } from '@/lib/work-routing-schedule'
import { scheduleOrderOperationsRouting } from '@/lib/order-operations-schedule'

export const dynamic = 'force-dynamic'
export async function GET() {
  try { return Response.json(await getRoutingOverview(), { headers: workRoutingHeaders }) }
  catch (error) { return workRoutingFailure(error) }
}
export async function PATCH(request: Request) {
  try {
    const result = await setRoutingSettings(await readWorkRoutingJson(request))
    if (result.settings.enabled) { scheduleWorkRouting(); scheduleOrderOperationsRouting() }
    return Response.json(result, { headers: workRoutingHeaders })
  } catch (error) { return workRoutingFailure(error) }
}
export async function POST(request: Request) {
  try {
    const body = await readWorkRoutingJson(request)
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !('action' in body) || body.action !== 'sweep') throw new WorkRoutingError('Choose the bounded routing sweep action.')
    return Response.json(await runAdminRoutingSweep(), { headers: workRoutingHeaders })
  } catch (error) { return workRoutingFailure(error) }
}
