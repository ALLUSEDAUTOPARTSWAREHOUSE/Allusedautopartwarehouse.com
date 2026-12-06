import 'server-only'
import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { requirePortalEmployee, verifyPortalEmployee, PortalAccessError, type PortalEmployee } from '@/lib/portal-employee'
import { WORK_IDLE_SECONDS, WORK_PRESENCE_TTL_SECONDS, WORK_SWEEP_LIMIT } from '@/lib/work-routing-policy'

type Row = Record<string, unknown>
type Database = Pick<Pool, 'query' | 'connect'>
type Dependencies = { database: Database; actor: () => Promise<PortalEmployee>; verify: typeof verifyPortalEmployee; now?: () => Date }
const ACTIVE_PO = "('draft','sent','confirmed')"
const TERMINAL_CASE = "('settled','resolved','cancelled')"
const timestamp = (value: unknown) => value instanceof Date ? value.toISOString() : String(value)
export class OperationsRoutingError extends Error {
  constructor(message: string, readonly status = 503, readonly code = 'OPERATIONS_ROUTING_UNAVAILABLE') { super(message); this.name = 'OperationsRoutingError' }
}
function failure(error: unknown): never {
  if (error instanceof OperationsRoutingError || error instanceof PortalAccessError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (['42P01', '42703'].includes(code)) throw new OperationsRoutingError('Apply the reviewed staff-access, work-routing and order-operations migrations before assigning purchasing and cases.', 503, 'OPERATIONS_ROUTING_STORAGE_UNAVAILABLE')
  throw new OperationsRoutingError('Assignment could not be confirmed. Refresh the order desk and assignment history before another check.')
}
export interface OperationsRoutingResult {
  checkedAt: string; enabled: boolean; limit: number; assigned: number;
  assignments: Array<{ entityType: 'purchase_order' | 'case'; entityId: string; orderId: string; staffId: string }>
}
export interface OperationsRoutingOverview {
  checkedAt: string; enabled: boolean;
  waiting: { purchaseOrders: number; supportCases: number; supplierRecoveries: number; financialCases: number };
  recent: Array<{ id: string; orderId: string; entityId: string; entityType: string; summary: string; createdAt: string }>;
  historyLimit: number;
}

export function createOperationsRoutingService(deps: Dependencies) {
  const now = deps.now || (() => new Date()), database = deps.database
  async function administrator() {
    const person = await deps.actor()
    if (!person.administrator) throw new PortalAccessError('Full administrator access is required.', 403, 'FORBIDDEN')
    return person
  }
  async function getOverview(): Promise<OperationsRoutingOverview> {
    const actor = await administrator()
    try {
      await deps.verify(database, actor)
      const state = (await database.query<Row>('SELECT enabled FROM public.work_routing_settings WHERE id=1')).rows[0]
      if (!state) throw new OperationsRoutingError('Automatic assignment settings have not been initialized.')
      const [counts, history] = await Promise.all([
        database.query<Row>(`SELECT
          (SELECT count(*) FROM public.order_ops_purchase_orders p JOIN public.orders o ON o.id=p.order_id WHERE p.buyer_id IS NULL AND p.status IN ${ACTIVE_PO} AND o.status NOT IN ('cancelled','refunded')) AS purchase_orders,
          (SELECT count(*) FROM public.order_ops_cases c WHERE c.assigned_staff_id IS NULL AND c.status NOT IN ${TERMINAL_CASE} AND c.kind='support') AS support_cases,
          (SELECT count(*) FROM public.order_ops_cases c WHERE c.assigned_staff_id IS NULL AND c.status NOT IN ${TERMINAL_CASE} AND c.kind='supplier_recovery') AS supplier_recoveries,
          (SELECT count(*) FROM public.order_ops_cases c WHERE c.assigned_staff_id IS NULL AND c.status NOT IN ${TERMINAL_CASE} AND c.kind IN ('customer_refund','dispute','store_credit')) AS financial_cases`),
        database.query<Row>(`SELECT id,order_id,entity_id,entity_type,summary,created_at FROM public.order_ops_events WHERE action='automatic_assignment' ORDER BY created_at DESC,id DESC LIMIT 50`),
      ])
      const row = counts.rows[0]
      return { checkedAt: now().toISOString(), enabled: state.enabled === true,
        waiting: { purchaseOrders: Number(row.purchase_orders), supportCases: Number(row.support_cases), supplierRecoveries: Number(row.supplier_recoveries), financialCases: Number(row.financial_cases) },
        recent: history.rows.map(item => ({ id: String(item.id), orderId: String(item.order_id), entityId: String(item.entity_id), entityType: String(item.entity_type), summary: String(item.summary), createdAt: timestamp(item.created_at) })), historyLimit: 50 }
    } catch (error) { return failure(error) }
  }
  async function sweep(options: { limit?: number; actor?: PortalEmployee } = {}): Promise<OperationsRoutingResult> {
    const limit = Number.isSafeInteger(options.limit) ? Math.max(1, Math.min(WORK_SWEEP_LIMIT, options.limit!)) : WORK_SWEEP_LIMIT
    let client: PoolClient | undefined, commitStarted = false, failed = true
    try {
      client = await database.connect()
      await client.query('BEGIN')
      if (options.actor) {
        if (!options.actor.administrator) throw new PortalAccessError('Full administrator access is required.', 403, 'FORBIDDEN')
        await deps.verify(client, options.actor, true)
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('auapw-order-operations-routing',0))")
      const state = (await client.query<Row>('SELECT enabled FROM public.work_routing_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!state) throw new OperationsRoutingError('Automatic assignment settings have not been initialized.')
      const at = now(), checkedAt = at.toISOString()
      const result: OperationsRoutingResult = { checkedAt, enabled: state.enabled === true, limit, assigned: 0, assignments: [] }
      if (result.enabled) {
        const eligible = (await client.query<Row>(`SELECT s.id,s.name,s.role FROM public.staff_members s JOIN public.staff_work_presence p ON p.staff_id=s.id
          JOIN public.staff_credentials credentials ON credentials.staff_id=s.id
          WHERE s.status='active' AND s.role IN ('buying_team','finance_team','support_team') AND p.availability='available'
          AND EXISTS(SELECT 1 FROM public.staff_presence_tabs t WHERE t.staff_id=s.id AND t.visible=TRUE AND t.last_seen_at>=$1 AND t.last_interaction_at>=$2
            AND t.session_version=credentials.session_version AND t.session_expires_at>$3 AND t.staff_role=s.role AND t.staff_email=s.email)
          ORDER BY s.id FOR SHARE OF s,p,credentials`, [new Date(at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000).toISOString(), new Date(at.getTime() - WORK_IDLE_SECONDS * 1000).toISOString(), checkedAt])).rows
        const roles = new Set(eligible.map(row => String(row.role)))
        if (eligible.length) {
          const work = (await client.query<Row>(`SELECT * FROM (
            SELECT 'purchase_order' AS entity_type,p.id,p.order_id,p.created_at,'buying_team' AS role FROM public.order_ops_purchase_orders p JOIN public.orders o ON o.id=p.order_id
              WHERE p.buyer_id IS NULL AND p.status IN ${ACTIVE_PO} AND o.status NOT IN ('cancelled','refunded')
            UNION ALL SELECT 'case' AS entity_type,c.id,c.order_id,c.created_at,
              CASE WHEN c.kind='support' THEN 'support_team' WHEN c.kind='supplier_recovery' THEN 'buying_team' ELSE 'finance_team' END AS role
              FROM public.order_ops_cases c WHERE c.assigned_staff_id IS NULL AND c.status NOT IN ${TERMINAL_CASE}
          ) work WHERE (role='buying_team' AND $1::boolean) OR (role='finance_team' AND $2::boolean) OR (role='support_team' AND $3::boolean)
          ORDER BY created_at,entity_type,id LIMIT $4`, [roles.has('buying_team'), roles.has('finance_team'), roles.has('support_team'), limit])).rows
          const workload = (await client.query<Row>(`SELECT staff_id,count(*)::int AS active,MAX(updated_at) AS last_assigned_at FROM (
            SELECT buyer_id AS staff_id,updated_at FROM public.order_ops_purchase_orders WHERE buyer_id IS NOT NULL AND status IN ${ACTIVE_PO}
            UNION ALL SELECT assigned_staff_id AS staff_id,updated_at FROM public.order_ops_cases WHERE assigned_staff_id IS NOT NULL AND status NOT IN ${TERMINAL_CASE}
            UNION ALL SELECT a.staff_id,a.updated_at FROM public.chat_assignments a JOIN public.chat_conversations c ON c.id=a.conversation_id WHERE c.status='open'
          ) work GROUP BY staff_id`)).rows
          const loads = new Map(workload.map(row => [String(row.staff_id), { active: Number(row.active), last: row.last_assigned_at == null ? '' : timestamp(row.last_assigned_at) }]))
          for (const row of work) {
            const person = eligible.filter(item => item.role === row.role).sort((a, b) => {
              const left = loads.get(String(a.id)), right = loads.get(String(b.id))
              return (left?.active || 0) - (right?.active || 0) || (left?.last || '').localeCompare(right?.last || '') || String(a.id).localeCompare(String(b.id))
            })[0]
            if (!person) continue
            const orderId = String(row.order_id), entityId = String(row.id), entityType = row.entity_type === 'purchase_order' ? 'purchase_order' : 'case'
            // Same source-order lock order as manual operations edits. Recheck
            // owner and status after these locks; concurrent manual owners win.
            await client.query("SELECT pg_advisory_xact_lock(hashtext('order-operations:' || $1))", [orderId])
            const source = (await client.query<Row>('SELECT status FROM public.orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0]
            if (!source || (entityType === 'purchase_order' && ['cancelled', 'refunded'].includes(String(source.status)))) continue
            await client.query('SELECT order_id FROM public.order_ops_orders WHERE order_id=$1 FOR UPDATE', [orderId])
            const claimed = entityType === 'purchase_order'
              ? await client.query<Row>(`UPDATE public.order_ops_purchase_orders SET buyer_id=$2,version=version+1,updated_at=$3 WHERE id=$1 AND order_id=$4 AND buyer_id IS NULL AND status IN ${ACTIVE_PO} RETURNING id`, [entityId, person.id, checkedAt, orderId])
              : await client.query<Row>(`UPDATE public.order_ops_cases SET assigned_staff_id=$2,version=version+1,updated_at=$3 WHERE id=$1 AND order_id=$4 AND assigned_staff_id IS NULL AND status NOT IN ${TERMINAL_CASE}
                AND (CASE WHEN kind='support' THEN 'support_team' WHEN kind='supplier_recovery' THEN 'buying_team' ELSE 'finance_team' END)=$5 RETURNING id`, [entityId, person.id, checkedAt, orderId, person.role])
            if (!claimed.rows.length) continue
            await client.query('UPDATE public.order_ops_orders SET version=version+1,updated_at=$2 WHERE order_id=$1', [orderId, checkedAt])
            const actor = options.actor
            await client.query(`INSERT INTO public.order_ops_events(id,request_id,order_id,entity_type,entity_id,actor_id,actor_name,actor_role,action,summary,changed_fields,detail_json,created_at)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,'automatic_assignment',$9,$10::jsonb,$11::jsonb,$12)`, [randomUUID(), randomUUID(), orderId, entityType, entityId,
              actor?.id || 'system', actor?.name || 'Automatic work routing', actor?.role || 'system',
              `Assigned ${entityType === 'purchase_order' ? 'purchase order' : 'case'} to ${String(person.name)} using confirmed browser availability.`,
              JSON.stringify([entityType === 'purchase_order' ? 'buyerId' : 'assignedToId']), JSON.stringify({ previousOwnerId: null, staffId: person.id, department: person.role }), checkedAt])
            loads.set(String(person.id), { active: (loads.get(String(person.id))?.active || 0) + 1, last: checkedAt })
            result.assignments.push({ entityType, entityId, orderId, staffId: String(person.id) })
          }
        }
      }
      result.assigned = result.assignments.length
      commitStarted = true
      await client.query('COMMIT'); failed = false
      return result
    } catch (error) {
      await client?.query('ROLLBACK').catch(() => undefined)
      if (commitStarted) throw new OperationsRoutingError('The assignment result is uncertain. Refresh current owners and audit history before another check.', 503, 'OPERATIONS_ROUTING_UNCERTAIN')
      return failure(error)
    } finally { client?.release(failed) }
  }
  async function runAdminSweep() { return sweep({ actor: await administrator() }) }
  return { getOverview, sweep, runAdminSweep }
}
const service = createOperationsRoutingService({ database: pool, actor: () => requirePortalEmployee(true), verify: verifyPortalEmployee })
export const getOperationsRoutingOverview = service.getOverview
export const runOrderOperationsRoutingSweep = service.sweep
export const runAdminOperationsRoutingSweep = service.runAdminSweep
