import { getCrmContact } from '@/lib/crm'
import { crmErrorResponse, crmResponseHeaders } from '@/lib/crm-http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await context.params
    return Response.json(await getCrmContact(key, new URL(request.url).searchParams.get('scope') || 'operational'), { headers: crmResponseHeaders })
  } catch (error) { return crmErrorResponse(error) }
}
