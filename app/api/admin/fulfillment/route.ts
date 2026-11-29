import { z } from 'zod'
import { getAdminSession } from '@/lib/admin-auth'
import { getFulfillmentOverview, setAutomaticEmail } from '@/lib/fulfillment'
import { fulfillmentFailure, fulfillmentHeaders, readFulfillmentBody } from '@/lib/fulfillment-http'

const schema = z.object({ automaticEmail: z.boolean(), confirm: z.literal(true) }).strict()
export async function GET() {
  try { return Response.json(await getFulfillmentOverview(), { headers: fulfillmentHeaders }) } catch (error) { return fulfillmentFailure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: fulfillmentHeaders })
    const parsed = schema.safeParse(await readFulfillmentBody(request))
    if (!parsed.success) return Response.json({ error: 'Confirm the automatic shipment email setting.' }, { status: 400, headers: fulfillmentHeaders })
    return Response.json(await setAutomaticEmail(parsed.data.automaticEmail), { headers: fulfillmentHeaders })
  } catch (error) { return fulfillmentFailure(error) }
}
