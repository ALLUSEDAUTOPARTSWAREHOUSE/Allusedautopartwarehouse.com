import { createHash, timingSafeEqual } from 'node:crypto'
import { runOrderOperationsRoutingSweep } from '@/lib/order-operations-routing'
import { operationsRoutingFailure, operationsRoutingHeaders } from '@/lib/order-operations-routing-http'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const digest = (value: string) => createHash('sha256').update(value).digest()
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: operationsRoutingHeaders })
  try { return Response.json(await runOrderOperationsRoutingSweep(), { headers: operationsRoutingHeaders }) }
  catch (error) { return operationsRoutingFailure(error) }
}
