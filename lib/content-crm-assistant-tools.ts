import 'server-only'
import { tool } from 'ai'
import { z } from 'zod'
import { getCrmSyncSnapshot } from '@/lib/crm-sync'
import { contentStudio } from '@/lib/content-studio'

/** These tools expose bounded evidence. The workspace owns every mutation. */
export function createContentCrmAssistantTools() {
  return {
    getCrmSyncReport: tool({
      description: 'Read native CRM matching totals, classification scope, background-sync setting and recent durable run receipts. This does not contact an external CRM, resolve identities, mark test records, assign work or start a sync. Customer identities and source free text are omitted.',
      inputSchema: z.object({ scope: z.enum(['operational', 'test', 'unreviewed', 'all']).default('operational') }).strict(),
      execute: async ({ scope }) => {
        const snapshot = await getCrmSyncSnapshot({ view: 'runs', scope, page: 1, pageSize: 10 })
        return { available: true, checkedAt: snapshot.checkedAt, sourceUrl: '/admin/crm-sync', scope: snapshot.scope, summary: snapshot.summary, backgroundSync: snapshot.backgroundSync,
          lastRun: snapshot.lastRun, recentRuns: snapshot.runs.map(({ id, requestId, processed, linked, ambiguous, standalone, remaining, createdAt }) => ({ id, requestId, processed, linked, ambiguous, standalone, remaining, createdAt })),
          limit: 10, note: snapshot.note, limitations: 'Sync totals cover the stated native source scope. A match is not a new account, an assignment or proof of an exact order. VIN matching is unavailable in the current CRM source schema. Follow source links to review ambiguous or stale matches.' }
      },
    }),
    getContentWorkReport: tool({
      description: 'Read either the latest twenty Content studio runs or the top thirty structured enquiry topics. Returns recorded status, missing-field names and source links. No generation, paid model call, approval, product write, publication or outbound message is performed.',
      inputSchema: z.object({ view: z.enum(['queue', 'backlog']).default('queue') }).strict(),
      execute: async ({ view }) => {
        if (view === 'backlog') return { available: true, sourceUrl: '/admin/content-studio', ...(await contentStudio.backlog()) }
        const snapshot = await contentStudio.listRuns(1)
        return { available: true, checkedAt: snapshot.checkedAt, sourceUrl: '/admin/content-studio', runs: snapshot.runs.map(run => ({ id: run.id, format: run.format, status: run.status, engine: run.engine, model: run.model, createdAt: run.createdAt, updatedAt: run.updatedAt, sourceUrl: run.evidence.sourceUrl, missingFields: run.draft?.missingFields ?? [], productEditorUrl: run.productEditorUrl, publicUrl: run.publicUrl })),
          page: snapshot.page, limit: 20, hasMore: snapshot.hasMore, note: 'Latest recorded runs only, not lifetime totals. AI chooses a constrained layout; factual copy comes from structured source fields. Unknown VIN, mileage and warranty stay unknown. Product copy is saved as a private draft before separate product publication. Guides require explicit approval and publication. Response templates remain unsent.' }
      },
    }),
  }
}
