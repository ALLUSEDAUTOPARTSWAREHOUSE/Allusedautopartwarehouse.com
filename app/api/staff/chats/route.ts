import { listAssignedChats } from '@/lib/work-routing'
import { workRoutingFailure, workRoutingHeaders } from '@/lib/work-routing-http'

export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  try { return Response.json(await listAssignedChats(Object.fromEntries(new URL(request.url).searchParams)), { headers: workRoutingHeaders }) }
  catch (error) { return workRoutingFailure(error) }
}
