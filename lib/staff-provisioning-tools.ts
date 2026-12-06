import 'server-only'
import { tool } from 'ai'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { provisionLimitedStaff } from '@/lib/staff-provisioning'
import type { DirectStaffProvisioningIntent } from '@/lib/staff-provisioning-intent'

export function createStaffProvisioningTools(intent: DirectStaffProvisioningIntent) {
  return {
    provisionLimitedStaffByEmail: tool({
      description: 'Execute only the current administrator’s server-bound, explicit create/invite command. The recipient, Limited access, requested/default department and retry ID are already fixed by the server and cannot be chosen or changed here. Creates an active Limited staff profile and attempts its secure setup invitation. No password or token is returned. An existing unrelated email is a conflict, never a permission change. Report the exact result: provider acceptance is not delivery or completed setup.',
      inputSchema: z.object({}).strict(),
      execute: async () => {
        const result = await provisionLimitedStaff(intent)
        revalidatePath('/admin/team')
        return result
      },
    }),
  }
}
