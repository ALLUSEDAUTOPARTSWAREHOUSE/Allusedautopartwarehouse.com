import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requirePortalEmployee, PortalAccessError } from '@/lib/portal-employee'
import { contentMutationSchema } from '@/lib/content-studio-policy'
import { contentStudio, ContentStudioError } from '@/lib/content-studio'
import { readStaffManagementJson, staffResponseHeaders } from '@/lib/staff-management-http'
import { StaffManagementError } from '@/lib/staff-management'

export const runtime = 'nodejs'
export const maxDuration = 60
const querySchema = z.object({ view: z.enum(['queue', 'backlog', 'run', 'events']).default('queue'), runId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).max(10000).default(1) }).strict()
function failed(error: unknown) {
  if (error instanceof ContentStudioError || error instanceof PortalAccessError || error instanceof StaffManagementError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: staffResponseHeaders })
  return Response.json({ error: 'Content studio is unavailable. Check the saved run before retrying.', code: 'CONTENT_UNAVAILABLE' }, { status: 503, headers: staffResponseHeaders })
}
export async function GET(request: Request) {
  try {
    await requirePortalEmployee(true)
    const input = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!input.success) throw new ContentStudioError('Use a supported content view and page.')
    const { view, runId, page } = input.data
    if (view === 'backlog') return Response.json(await contentStudio.backlog(), { headers: staffResponseHeaders })
    if (view === 'run' || view === 'events') {
      if (!runId) throw new ContentStudioError('Choose a saved content run.')
      return Response.json(view === 'run' ? { run: await contentStudio.getRun(runId) } : await contentStudio.events(runId), { headers: staffResponseHeaders })
    }
    return Response.json(await contentStudio.listRuns(page), { headers: staffResponseHeaders })
  } catch (error) { return failed(error) }
}
export async function POST(request: Request) {
  try {
    await requirePortalEmployee(true)
    const input = await readStaffManagementJson(request, contentMutationSchema, { maxBytes: 4096, invalidMessage: 'Review the content source, model and exact action.' })
    const run = await contentStudio.mutate(input)
    revalidatePath('/admin/content-studio')
    if (input.action === 'save_product_draft' && run.productEditorUrl) revalidatePath(run.productEditorUrl)
    if (input.action === 'publish_page' || input.action === 'unpublish_page') { revalidatePath(`/parts-guides/${run.id}`); revalidatePath('/parts-guides') }
    return Response.json({ success: true, requestId: input.requestId, run }, { headers: staffResponseHeaders })
  } catch (error) { return failed(error) }
}
