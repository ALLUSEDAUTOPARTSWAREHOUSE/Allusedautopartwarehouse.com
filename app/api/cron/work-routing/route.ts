import { createHash, timingSafeEqual } from 'node:crypto'
import { runRoutingSweep } from '@/lib/work-routing'
import { workRoutingFailure, workRoutingHeaders } from '@/lib/work-routing-http'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const digest = (value: string) => createHash('sha256').update(value).digest()
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: workRoutingHeaders })
  try { return Response.json(await runRoutingSweep(), { headers: workRoutingHeaders }) }
  catch (error) { return workRoutingFailure(error) }
}
