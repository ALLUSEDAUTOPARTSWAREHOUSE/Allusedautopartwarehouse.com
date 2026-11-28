import { getAssignedChat, saveAssignedChat } from '@/lib/work-routing'
import { readWorkRoutingJson, workRoutingFailure, workRoutingHeaders } from '@/lib/work-routing-http'
import { revalidatePath } from 'next/cache'

type Context = { params: Promise<{ id: string }> }
export const dynamic = 'force-dynamic'
export async function GET(_request: Request, context: Context) {
  try { return Response.json(await getAssignedChat((await context.params).id), { headers: workRoutingHeaders }) }
  catch (error) { return workRoutingFailure(error) }
}
export async function POST(request: Request, context: Context) {
  try {
    const result = await saveAssignedChat((await context.params).id, await readWorkRoutingJson(request))
    revalidatePath('/staff/support'); revalidatePath('/admin/chats'); revalidatePath('/admin/work-routing')
    return Response.json(result, { headers: workRoutingHeaders })
  } catch (error) { return workRoutingFailure(error) }
}
