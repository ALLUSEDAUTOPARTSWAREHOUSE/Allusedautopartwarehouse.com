import { staffInviteSchema, staffRevokeInviteSchema } from '@/lib/staff-access'
import { getStaffInvitation, inviteStaffMember, revokeStaffInvitations, requireStaffAdministrator } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'
export const maxDuration = 60
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireStaffAdministrator()
    const { id } = await params
    const requestId = new URL(request.url).searchParams.get('requestId') || undefined
    return Response.json(await getStaffInvitation(id, requestId), { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffInviteSchema, { maxBytes: 1024 })
    const { id } = await params
    return Response.json(await inviteStaffMember(id, input), { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffRevokeInviteSchema, { optionalBody: true, maxBytes: 1024 })
    const { id } = await params
    return Response.json(await revokeStaffInvitations(id, input), { headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
