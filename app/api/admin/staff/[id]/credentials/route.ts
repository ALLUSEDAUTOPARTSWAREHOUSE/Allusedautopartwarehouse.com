import { staffCredentialsSchema } from '@/lib/staff-access'
import { requireStaffAdministrator, setStaffCredentials } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffCredentialsSchema, { maxBytes: 2048 })
    const { id } = await params
    return Response.json(await setStaffCredentials(id, input), { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
