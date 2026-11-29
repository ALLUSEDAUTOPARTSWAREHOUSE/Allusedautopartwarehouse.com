import 'server-only'
import { after } from 'next/server'
import { runOrderOperationsRoutingSweep } from '@/lib/order-operations-routing'

/** Register only after a committed operation or confirmed availability update. */
export function scheduleOrderOperationsRouting() {
  try {
    after(async () => {
      try { await runOrderOperationsRoutingSweep({ limit: 5 }) }
      catch { console.warn('[order-operations] Assignment deferred; review the confirmed owners and waiting work.') }
    })
  } catch {
    // The authenticated fallback and next staff heartbeat revisit waiting work.
  }
}
