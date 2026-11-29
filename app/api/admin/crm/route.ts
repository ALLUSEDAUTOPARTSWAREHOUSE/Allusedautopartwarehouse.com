import { revalidatePath } from 'next/cache'
import { createCrmItem, getCrmSnapshot, requireCrmAdministrator, updateCrmItem } from '@/lib/crm'
import { crmErrorResponse, crmResponseHeaders, readCrmJson } from '@/lib/crm-http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  try { return Response.json(await getCrmSnapshot(Object.fromEntries(new URL(request.url).searchParams)), { headers: crmResponseHeaders }) }
  catch (error) { return crmErrorResponse(error) }
}
export async function POST(request: Request) {
  try {
    await requireCrmAdministrator()
    const result = await createCrmItem(await readCrmJson(request))
    revalidatePath('/admin/crm')
    return Response.json(result, { status: 'assignment' in result ? 200 : 201, headers: crmResponseHeaders })
  } catch (error) { return crmErrorResponse(error) }
}
export async function PATCH(request: Request) {
  try {
    await requireCrmAdministrator()
    const result = await updateCrmItem(await readCrmJson(request))
    revalidatePath('/admin/crm')
    return Response.json(result, { headers: crmResponseHeaders })
  } catch (error) { return crmErrorResponse(error) }
}
