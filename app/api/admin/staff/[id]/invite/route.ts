import { staffInviteSchema } from '@/lib/staff-access'
import { inviteStaffMember, requireStaffAdministrator } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffInviteSchema, { optionalBody: true, maxBytes: 1024 })
    const { id } = await params
    return Response.json(await inviteStaffMember(id, input), { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
