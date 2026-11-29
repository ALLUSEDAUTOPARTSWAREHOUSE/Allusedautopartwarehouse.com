import { getOperationsRoutingOverview, runAdminOperationsRoutingSweep } from '@/lib/order-operations-routing'
import { operationsRoutingFailure, operationsRoutingHeaders, readOperationsRoutingRequest } from '@/lib/order-operations-routing-http'

export const dynamic = 'force-dynamic'
export async function GET() {
  try { return Response.json(await getOperationsRoutingOverview(), { headers: operationsRoutingHeaders }) }
  catch (error) { return operationsRoutingFailure(error) }
}
export async function POST(request: Request) {
  try {
    await readOperationsRoutingRequest(request)
    return Response.json(await runAdminOperationsRoutingSweep(), { headers: operationsRoutingHeaders })
  } catch (error) { return operationsRoutingFailure(error) }
}
