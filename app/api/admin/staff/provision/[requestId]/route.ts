import { getStaffProvisioning, staffProvisioningErrorResponse } from '@/lib/staff-provisioning'
import { staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'

export async function GET(_request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const { requestId } = await params
    return Response.json(await getStaffProvisioning(requestId), { headers: staffResponseHeaders })
  } catch (error) { return staffProvisioningErrorResponse(error) }
}
