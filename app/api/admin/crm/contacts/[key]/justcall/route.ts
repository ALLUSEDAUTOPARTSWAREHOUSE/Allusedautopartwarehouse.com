import { revalidatePath } from 'next/cache'
import { requireCrmAdministrator, syncJustCallCalls } from '@/lib/crm'
import { crmErrorResponse, crmResponseHeaders, readCrmJson } from '@/lib/crm-http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** Copies this contact's recent JustCall calls into the CRM. It reads JustCall only; it never places a call. */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    await requireCrmAdministrator()
    const { key } = await context.params
    const result = await syncJustCallCalls(key, await readCrmJson(request))
    revalidatePath('/admin/crm')
    return Response.json(result, { headers: crmResponseHeaders })
  } catch (error) { return crmErrorResponse(error) }
}
