import { z } from 'zod'

/** Shared public policy only. This module has no database or session imports. */
export const STAFF_ACCESS_LEVELS = ['limited', 'all'] as const
export type StaffAccessLevel = typeof STAFF_ACCESS_LEVELS[number]
export const staffAccessLevelSchema = z.enum(STAFF_ACCESS_LEVELS)
export const STAFF_ROLES = ['sales_agent', 'support_team', 'buying_team', 'finance_team', 'developer_team'] as const
export const staffRoleSchema = z.enum(STAFF_ROLES)
export type StaffDepartmentRole = typeof STAFF_ROLES[number]
export const STAFF_ROLE_LABELS: Record<StaffDepartmentRole, string> = {
  sales_agent: 'Sales', support_team: 'Support', buying_team: 'Buying', finance_team: 'Finance', developer_team: 'Development',
}
export const STAFF_ACCESS_LABELS: Record<StaffAccessLevel, string> = { limited: 'Limited access', all: 'All access' }
export function normalizeStaffAccessLevel(value: unknown): StaffAccessLevel { return value === 'all' ? 'all' : 'limited' }

const singleLine = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f]/.test(value), 'Use a single line of text.')
const optionalText = (max: number) => singleLine(max).nullable().optional()
export const staffIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/)
export const staffUpdatedAtSchema = z.string().datetime().max(40)
const profileFields = {
  // An email-only invite uses the exact bounded email as a provisional label.
  name: singleLine(200).refine(value => value.length > 0, 'Name is required.'),
  email: z.string().trim().email().max(200).transform(value => value.toLowerCase()),
  phone: optionalText(30),
  role: staffRoleSchema,
  department: optionalText(120),
  title: optionalText(120),
  status: z.enum(['active', 'inactive']),
  notes: z.string().trim().max(4000).nullable().optional(),
  accessLevel: staffAccessLevelSchema,
}
export const staffCreateSchema = z.object({
  ...profileFields,
  status: profileFields.status.default('active'),
  accessLevel: staffAccessLevelSchema.default('limited'),
  confirmAllAccess: z.boolean().optional().default(false),
}).strict().superRefine((value, context) => {
  if (value.accessLevel === 'all' && !value.confirmAllAccess) context.addIssue({ code: 'custom', path: ['confirmAllAccess'], message: 'Explicitly confirm all dashboard access.' })
})
export const staffUpdateSchema = z.object(profileFields).partial().extend({
  confirmAllAccess: z.boolean().optional(),
  expectedUpdatedAt: staffUpdatedAtSchema.optional(),
}).strict().refine(value => Object.keys(value).some(key => key !== 'confirmAllAccess' && key !== 'expectedUpdatedAt'), 'Provide at least one profile change.')
export const staffDeleteSchema = z.object({ expectedUpdatedAt: staffUpdatedAtSchema.optional() }).strict()
export const staffCredentialsSchema = z.object({ password: z.string().min(12).max(256), expectedUpdatedAt: staffUpdatedAtSchema.optional() }).strict()
export const staffInviteSchema = z.object({ requestId: z.string().uuid(), expectedUpdatedAt: staffUpdatedAtSchema.optional() }).strict()
export const staffRevokeInviteSchema = z.object({ expectedUpdatedAt: staffUpdatedAtSchema.optional() }).strict()
export const staffAcceptInviteSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/), staffId: staffIdSchema, password: z.string().min(12).max(256) }).strict()

export type StaffInvitationStatus = 'not_invited' | 'pending' | 'accepted' | 'failed' | 'revoked' | 'expired'
export type StaffInvitationDelivery = 'sending' | 'accepted' | 'not_attempted' | 'rejected' | 'unknown'
export interface StaffInvitationSummary {
  status: StaffInvitationStatus
  deliveryState: StaffInvitationDelivery | null
  requestId: string | null
  createdAt: string | null
  expiresAt: string | null
  acceptedAt: string | null
  message: string
}

export interface StaffProfile {
  id: string
  name: string
  email: string
  phone: string | null
  role: StaffDepartmentRole
  department: string | null
  title: string | null
  status: 'active' | 'inactive'
  notes: string | null
  accessLevel: StaffAccessLevel
  createdAt: string
  updatedAt: string
  invitation?: StaffInvitationSummary
}

export type StaffCreateInput = z.input<typeof staffCreateSchema>
export type StaffUpdateInput = z.input<typeof staffUpdateSchema>
