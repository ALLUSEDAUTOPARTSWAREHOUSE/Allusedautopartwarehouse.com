import { revalidatePath } from 'next/cache'
import { staffCreateSchema } from '@/lib/staff-access'
import { createStaffProfile, listStaffProfiles, requireStaffAdministrator } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'

export async function GET() {
  try { return Response.json(await listStaffProfiles(), { headers: staffResponseHeaders }) }
  catch (error) { return staffErrorResponse(error) }
}

export async function POST(request: Request) {
  try {
    await requireStaffAdministrator()
    const input = await readStaffManagementJson(request, staffCreateSchema)
    const result = await createStaffProfile(input)
    revalidatePath('/admin/team')
    return Response.json(result, { status: 201, headers: staffResponseHeaders })
  } catch (error) { return staffErrorResponse(error) }
}
