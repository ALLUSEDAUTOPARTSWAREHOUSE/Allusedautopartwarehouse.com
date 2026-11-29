import { revalidatePath } from 'next/cache'
import { requirePortalEmployee } from '@/lib/portal-employee'
import { getCrmSyncSnapshot, mutateCrmSync } from '@/lib/crm-sync'
import { crmSyncErrorResponse, crmSyncHeaders, readCrmSyncJson } from '@/lib/crm-sync-http'
export const runtime = 'nodejs'
export const maxDuration = 60
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  try { return Response.json(await getCrmSyncSnapshot(Object.fromEntries(new URL(request.url).searchParams)), { headers: crmSyncHeaders }) }
  catch (error) { return crmSyncErrorResponse(error) }
}
export async function POST(request: Request) {
  try {
    await requirePortalEmployee(true)
    const result = await mutateCrmSync(await readCrmSyncJson(request))
    revalidatePath('/admin/crm'); revalidatePath('/admin/crm-sync'); revalidatePath('/admin/analytics')
    return Response.json(result, { headers: crmSyncHeaders })
  } catch (error) { return crmSyncErrorResponse(error) }
}
