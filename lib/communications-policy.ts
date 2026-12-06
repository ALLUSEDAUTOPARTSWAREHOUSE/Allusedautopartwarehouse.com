import { z } from 'zod'

/** Public configuration contains presence flags and sender identity, never credentials. */
export const communicationSections = ['calls', 'sent', 'received', 'domains'] as const
export const communicationsReadSchema = z.object({
  section: z.enum(communicationSections),
  cursor: z.string().trim().min(1).max(200).optional(),
}).strict()
export type CommunicationsSection = typeof communicationSections[number]
export type CommunicationsReadInput = z.input<typeof communicationsReadSchema>
export type CommunicationStatus = 'ready' | 'not_configured' | 'not_enabled' | 'forbidden' | 'rate_limited' | 'unavailable'
export interface CommunicationsConfiguration {
  checkedAt: string
  setupUrl: string
  justcall: {
    configured: boolean
    credentials: Array<{ name: string; set: boolean }>
    dashboardUrl: string
    credentialsUrl: string
    docsUrl: string
  }
  email: {
    provider: 'Resend'
    configured: boolean
    credentials: Array<{ name: string; set: boolean }>
    sender: string | null
    senderMode: 'custom' | 'test' | 'invalid'
    receivingEnabled: boolean
    dashboardUrl: string
    domainsUrl: string
    docsUrl: string
  }
}
export interface CallIndexItem {
  id: string
  dateTimeUtc: string | null
  contactName: string | null
  contactNumber: string | null
  agentName: string | null
  agentId: string | null
  lineNumber: string | null
  direction: string | null
  outcome: string | null
  disposition: string | null
  durationSeconds: number | null
}
export interface EmailIndexItem {
  id: string
  from: string | null
  to: string[]
  subject: string | null
  createdAt: string | null
  lastEvent: string | null
}
export interface EmailDomainItem {
  id: string
  name: string | null
  status: string | null
  sending: string | null
  receiving: string | null
  matchesSender: boolean
}
export interface CommunicationsIndex {
  section: CommunicationsSection
  status: CommunicationStatus
  checkedAt: string
  message: string
  items: Array<CallIndexItem | EmailIndexItem | EmailDomainItem> | null
  pageSize: number
  hasMore: boolean | null
  nextCursor: string | null
  sourceUrl: string
  limitations: string[]
}
