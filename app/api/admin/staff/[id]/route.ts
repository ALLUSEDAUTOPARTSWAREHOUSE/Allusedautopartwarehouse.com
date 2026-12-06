import { revalidatePath } from 'next/cache'
import { staffDeleteSchema, staffUpdateSchema } from '@/lib/staff-access'
import { deleteStaffProfile, requireStaffAdministrator, updateStaffProfile } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'
type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, context: Context) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffUpdateSchema)
    const { id } = await context.params
    const result = await updateStaffProfile(id, input)
    revalidatePath('/admin/team')
    return Response.json(result, { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}

export async function DELETE(request: Request, context: Context) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffDeleteSchema, { optionalBody: true, maxBytes: 1024 })
    const { id } = await context.params
    const result = await deleteStaffProfile(id, input)
    revalidatePath('/admin/team')
    return Response.json(result, { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
