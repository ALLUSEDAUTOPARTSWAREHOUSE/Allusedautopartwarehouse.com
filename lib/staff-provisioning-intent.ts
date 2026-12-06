import 'server-only'
import { createHash } from 'node:crypto'
import { parseDirectStaffProvisioningText, type ParsedStaffProvisioningInput } from '@/lib/staff-provisioning-policy'

export type DirectStaffProvisioningIntent = Readonly<ParsedStaffProvisioningInput>
export { parseDirectStaffProvisioningText } from '@/lib/staff-provisioning-policy'

/** Bind the capability to the CURRENT authenticated user's submit. SDK approval
 * resumes/regenerations and older user/tool/assistant messages cannot grant it. */
export function getDirectStaffProvisioningIntent(input: {
  actorId: string; id?: string; trigger?: string; messages: unknown[]
}): DirectStaffProvisioningIntent | undefined {
  if (input.trigger !== 'submit-message' || !input.id || !input.actorId) return undefined
  const last = input.messages.at(-1)
  if (!last || typeof last !== 'object' || !('role' in last) || last.role !== 'user' || !('id' in last) || typeof last.id !== 'string' || !last.id || !('parts' in last) || !Array.isArray(last.parts) || last.parts.length !== 1) return undefined
  const part = last.parts[0]
  if (!part || part.type !== 'text' || typeof part.text !== 'string') return undefined
  const intent = parseDirectStaffProvisioningText(part.text)
  if (!intent) return undefined
  // Stable per actor/chat/user message/exact intent. Retries cannot create a new
  // user or invite; this UUID is never chosen by the language model.
  const bytes = createHash('sha256').update(JSON.stringify(['staff-provisioning-v1', input.actorId, input.id, last.id, intent])).digest().subarray(0, 16)
  bytes[6] = (bytes[6] & 15) | 0x50; bytes[8] = (bytes[8] & 63) | 0x80
  const hex = bytes.toString('hex'), requestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  return Object.freeze({ intent: 'create_limited_staff_and_invite', requestId, ...intent })
}
