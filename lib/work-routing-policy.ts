import { z } from 'zod'
import type { StaffDepartmentRole } from '@/lib/staff-access'

/** Client-safe contracts. Browser presence is a reported signal, not proof of work. */
export const WORK_HEARTBEAT_SECONDS = 30
export const WORK_PRESENCE_TTL_SECONDS = 90
export const WORK_IDLE_SECONDS = 300
export const WORK_SWEEP_LIMIT = 20
export const WORK_TYPES = ['quote', 'order', 'chat'] as const
export type WorkType = typeof WORK_TYPES[number]
export type WorkAvailability = 'available' | 'away'
export type PresenceReason = 'available' | 'away' | 'hidden' | 'idle' | 'expired' | 'ineligible' | 'inactive'
export const PRESENCE_REASON_LABELS: Record<PresenceReason, string> = {
  available: 'Available for automatic assignment', away: 'Set to Away', hidden: 'No visible active tab',
  idle: 'No recent interaction', expired: 'Heartbeat expired', ineligible: 'Department is not eligible', inactive: 'Account is inactive',
}
const heartbeat = {
  tabId: z.string().uuid(), sequence: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), visible: z.boolean(),
  interactionAgeSeconds: z.number().int().min(0).max(86400).nullable(),
}
export const presenceInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('heartbeat'), ...heartbeat }).strict(),
  z.object({ action: z.literal('availability'), availability: z.enum(['available', 'away']), ...heartbeat }).strict(),
])
export type PresenceInput = z.input<typeof presenceInputSchema>
export const routingSettingsSchema = z.object({ enabled: z.boolean(), expectedUpdatedAt: z.string().datetime().optional() }).strict()
export interface WorkCounts { orders: number; quotes: number; chats: number }
export interface StaffPresenceResponse {
  checkedAt: string
  availability: WorkAvailability
  eligible: boolean
  reason: PresenceReason
  lastHeartbeatAt: string | null
  lastInteractionAt: string | null
  assignments: WorkCounts
  assignmentVersion: string
  routingEnabled: boolean
  heartbeatSeconds: number
  ttlSeconds: number
  idleSeconds: number
}
export interface RoutingStaff extends StaffPresenceResponse {
  id: string; name: string; role: StaffDepartmentRole; status: string
}
export interface RoutingAssignment {
  id: string; recordType: WorkType; recordId: string; staffId: string; staffName: string | null
  assignedAt: string; sourceUrl: string
}
export interface WorkRoutingOverview {
  checkedAt: string
  settings: { enabled: boolean; updatedAt: string }
  staff: RoutingStaff[]
  backlog: WorkCounts
  recentAssignments: RoutingAssignment[]
  eligibleUsers: { sales: number; support: number; buying: number; finance: number }
  limits: { staff: number; staffTotal: number; staffTruncated: boolean; assignments: number; sweep: number }
  note: string
}
export interface RoutingSweepResult {
  checkedAt: string; enabled: boolean; assigned: number; limit: number
  assignments: Array<{ recordType: WorkType; recordId: string; staffId: string }>
}
export const staffChatQuerySchema = z.object({
  status: z.enum(['open', 'closed', 'all']).default('open'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
}).strict()
export const staffChatIdSchema = z.string().uuid()
export const staffChatActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), requestId: z.string().uuid(), body: z.string().trim().min(1).max(2000) }).strict(),
  z.object({ action: z.literal('mark_read') }).strict(),
  z.object({ action: z.literal('set_status'), status: z.enum(['open', 'closed']) }).strict(),
])
export type StaffChatAction = z.input<typeof staffChatActionSchema>
export interface StaffChatConversation {
  id: string; customerName: string | null; status: 'open' | 'closed'; unreadForStaff: boolean
  lastMessageAt: string; createdAt: string; assignedAt: string; sourceUrl: string
}
export interface StaffChatIndex {
  checkedAt: string; conversations: StaffChatConversation[]
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean }
}
export interface StaffChatDetail {
  checkedAt: string; conversation: StaffChatConversation
  messages: Array<{ id: string; sender: 'customer' | 'admin'; body: string; createdAt: string }>
  messageLimit: number; hasMore: boolean
}
export interface StaffChatSaveResult {
  saved: true; duplicate: boolean; messageId: string | null; checkedAt: string
}
