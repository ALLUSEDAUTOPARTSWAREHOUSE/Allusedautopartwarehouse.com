import 'server-only'
import { after } from 'next/server'
import { runRoutingSweep } from '@/lib/work-routing'
import type { WorkType } from '@/lib/work-routing-policy'

/** Call only after the source record has committed. A routing failure must not
 * turn a saved customer request into a failed request or trigger a duplicate. */
export function scheduleWorkRouting(record?: { recordType: WorkType; recordId: string }) {
  try {
    after(async () => {
      try { await runRoutingSweep({ limit: record ? 1 : 5, ...record }) }
      catch { console.warn('[work-routing] Assignment deferred; review the routing workspace and unassigned backlog.') }
    })
  } catch {
    // Background contexts without Next's after() are covered by the protected
    // fallback sweep and subsequent staff heartbeats. No untracked promise.
  }
}
