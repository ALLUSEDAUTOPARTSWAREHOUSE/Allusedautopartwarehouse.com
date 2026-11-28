import { createHash, timingSafeEqual } from 'node:crypto'
import { runScheduledCrmSync } from '@/lib/crm-sync'
import { crmSyncErrorResponse, crmSyncHeaders } from '@/lib/crm-sync-http'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
const digest = (value: string) => createHash('sha256').update(value).digest()
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: crmSyncHeaders })
  try { return Response.json(await runScheduledCrmSync(), { headers: crmSyncHeaders }) }
  catch (error) { return crmSyncErrorResponse(error) }
}
