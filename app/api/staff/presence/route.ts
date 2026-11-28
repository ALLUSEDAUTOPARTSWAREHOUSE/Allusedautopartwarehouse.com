import { readMyPresence, savePresence } from '@/lib/work-routing'
import { readWorkRoutingJson, workRoutingFailure, workRoutingHeaders } from '@/lib/work-routing-http'
import { scheduleWorkRouting } from '@/lib/work-routing-schedule'
import { scheduleOrderOperationsRouting } from '@/lib/order-operations-schedule'

export const dynamic = 'force-dynamic'
export async function GET() {
  try { return Response.json(await readMyPresence(), { headers: workRoutingHeaders }) }
  catch (error) { return workRoutingFailure(error) }
}
export async function POST(request: Request) {
  try {
    const result = await savePresence(await readWorkRoutingJson(request))
    if (result.eligible && result.routingEnabled) { scheduleWorkRouting(); scheduleOrderOperationsRouting() }
    return Response.json(result, { headers: workRoutingHeaders })
  } catch (error) { return workRoutingFailure(error) }
}
