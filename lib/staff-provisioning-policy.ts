import { z } from 'zod'
import { staffAccessLevelSchema, staffIdSchema, staffRoleSchema, type StaffDepartmentRole } from '@/lib/staff-access'

/** Public request/response policy. No session, database, provider, or token code. */
export const staffProvisioningInputSchema = z.object({
  intent: z.literal('create_limited_staff_and_invite'),
  requestId: z.string().uuid(),
  email: z.string().trim().email().max(200).transform(value => value.toLowerCase()),
  role: staffRoleSchema.default('sales_agent'),
  name: z.string().trim().min(1).max(120).refine(value => !/[\u0000-\u001f]/.test(value)).optional(),
}).strict()
export type StaffProvisioningInput = z.input<typeof staffProvisioningInputSchema>
export type ParsedStaffProvisioningInput = z.output<typeof staffProvisioningInputSchema>

const invitationSchema = z.object({
  status: z.enum(['not_invited', 'pending', 'accepted', 'failed', 'revoked', 'expired']),
  deliveryState: z.enum(['sending', 'accepted', 'not_attempted', 'rejected', 'unknown']).nullable(),
  requestId: z.string().uuid().nullable(),
  createdAt: z.string().datetime().nullable(), expiresAt: z.string().datetime().nullable(), acceptedAt: z.string().datetime().nullable(),
  message: z.string().max(2000),
}).strict()
const staffSchema = z.object({
  id: staffIdSchema, name: z.string().min(1).max(200), email: z.string().email().max(200),
  phone: z.string().nullable(), role: staffRoleSchema, department: z.string().nullable(), title: z.string().nullable(),
  status: z.enum(['active', 'inactive']), notes: z.string().nullable(), accessLevel: staffAccessLevelSchema,
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(), invitation: invitationSchema.optional(),
}).strict()
export const staffProvisioningResultSchema = z.object({
  type: z.literal('staff-provisioning'), success: z.literal(true), requestId: z.string().uuid(), invitationRequestId: z.string().uuid(),
  duplicate: z.boolean(), profileCreated: z.literal(true), nameProvisional: z.boolean(),
  staff: staffSchema, invitation: invitationSchema,
  provisioningStatus: z.enum(['pending', 'accepted', 'failed', 'unknown', 'blocked']),
  sourceUrl: z.literal('/admin/team'), message: z.string().max(2400), errorCode: z.string().max(80).optional(),
}).strict()
export type StaffProvisioningResult = z.infer<typeof staffProvisioningResultSchema>
export function isStaffProvisioningResult(value: unknown): value is StaffProvisioningResult {
  return staffProvisioningResultSchema.safeParse(value).success
}

const roles: Record<string, StaffDepartmentRole> = { sales: 'sales_agent', support: 'support_team', buying: 'buying_team', finance: 'finance_team', development: 'developer_team', developer: 'developer_team' }

/** A deliberately small command grammar. Customer text, bare email mentions,
 * quoted/pasted instructions, multi-action requests and All grants do not match. */
export function parseDirectStaffProvisioningText(text: string): { email: string; role: StaffDepartmentRole } | null {
  if (text.length > 500 || /[\r\n`<>]/.test(text)) return null
  const value = text.trim()
  const full = value.match(/^(?:please\s+)?(?:create|add|invite)\s+(?:(?:a|an)\s+)?(?:new\s+)?(?:(sales|support|buying|finance|development|developer)\s+)?(?:user|staff(?:\s+member)?|account|agent)\s+(?:(?:with\s+(?:the\s+)?email|for|email)\s+)?(\S+?)(?:\s+and\s+(?:send\s+(?:a\s+|the\s+)?(?:setup\s+)?(?:invite|invitation)(?:\s+(?:email|link))?|invite\s+them))?[.!]?$/i)
  const simple = !full ? value.match(/^(?:please\s+)?invite\s+(\S+?)[.!]?$/i) : null
  const email = full?.[2] || simple?.[1]
  if (!email) return null
  const role = full?.[1] ? roles[full[1].toLowerCase()] : 'sales_agent'
  const checked = staffProvisioningInputSchema.safeParse({ intent: 'create_limited_staff_and_invite', requestId: '00000000-0000-4000-8000-000000000000', email, role })
  return checked.success ? { email: checked.data.email, role: checked.data.role } : null
}
