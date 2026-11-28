import { getCrmContact } from '@/lib/crm'
import { crmErrorResponse, crmResponseHeaders } from '@/lib/crm-http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params
    return Response.json(await getCrmContact(key), { headers: crmResponseHeaders })
  } catch (error) { return crmErrorResponse(error) }
}
