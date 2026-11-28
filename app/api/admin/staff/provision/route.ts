import { revalidatePath } from 'next/cache'
import { requirePortalEmployee } from '@/lib/portal-employee'
import { staffProvisioningInputSchema } from '@/lib/staff-provisioning-policy'
import { provisionLimitedStaff, staffProvisioningErrorResponse } from '@/lib/staff-provisioning'
import { readStaffManagementJson, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    await requirePortalEmployee(true)
    const input = await readStaffManagementJson(request, staffProvisioningInputSchema, { maxBytes: 2048, invalidMessage: 'Provide an email, request ID and explicit create-and-invite intent. Only Limited account provisioning is supported here.' })
    const result = await provisionLimitedStaff(input)
    revalidatePath('/admin/team')
    return Response.json(result, { status: result.duplicate ? 200 : 201, headers: staffResponseHeaders })
  } catch (error) { return staffProvisioningErrorResponse(error) }
}
