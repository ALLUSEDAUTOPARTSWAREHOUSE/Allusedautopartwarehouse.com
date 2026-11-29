import 'server-only'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { PortalAccessError, requirePortalEmployee, verifyPortalEmployee, type PortalEmployee } from '@/lib/portal-employee'
import {
  analyticsQuerySchema, type AnalyticsReport, type AnalyticsSection, type AnalyticsPopulation, type AnalyticsDemand,
  type AnalyticsRisk, type AnalyticsRiskItem, type AnalyticsUpsell, type AnalyticsRevenue, type AnalyticsSummary,
} from '@/lib/admin-analytics-policy'
import {
  ANALYTICS_TIME_ZONE, analyticsDay, analyticsDays, shiftAnalyticsDay, analyticsCount, analyticsCents,
  analyticsMoney, roundedDivision, demandForecast, revenueForecast,
} from '@/lib/admin-analytics-calculations'

type Row = Record<string, unknown>
export class AnalyticsError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_ANALYTICS_REQUEST') { super(message); this.name = 'AnalyticsError' }
}
const PAID = "('paid','shipped','delivered')"
const OPEN_QUOTES = "('new','contacted','quoted')"
const WINDOW = (field: string) => `${field} >= ($1::date AT TIME ZONE $3) AND ${field} < ($2::date AT TIME ZONE $3)`
const INCLUDED = '(classification.is_test IS DISTINCT FROM TRUE)'
const classificationJoin = (kind: 'order' | 'quote', alias: string) => `LEFT JOIN public.crm_record_classifications classification ON classification.record_type='${kind}' AND classification.record_id=${alias}.id::text`
const ORDERS_SQL = `/* analytics:orders */
  SELECT to_char(o.createdat AT TIME ZONE $3,'YYYY-MM-DD') AS day,
    count(*) FILTER(WHERE ${INCLUDED})::text AS included,
    count(*) FILTER(WHERE classification.is_test=FALSE)::text AS production,
    count(*) FILTER(WHERE classification.is_test IS NULL)::text AS unreviewed,
    count(*) FILTER(WHERE classification.is_test=TRUE)::text AS test,
    count(*) FILTER(WHERE ${INCLUDED} AND o.status IN ${PAID})::text AS paid_orders,
    count(*) FILTER(WHERE ${INCLUDED} AND o.status IN ('pending','reserved_pending_fitment','confirmed'))::text AS awaiting_payment,
    count(*) FILTER(WHERE ${INCLUDED} AND o.status IN ${PAID} AND (o.totalamount IS NULL OR NOT(o.totalamount::numeric BETWEEN 0 AND 9999999999999.99)))::text AS invalid_amounts,
    coalesce(sum(CASE WHEN ${INCLUDED} AND o.status IN ${PAID} AND o.totalamount::numeric BETWEEN 0 AND 9999999999999.99 THEN round(o.totalamount::numeric*100) ELSE 0 END),0)::text AS paid_cents
  FROM public.orders o ${classificationJoin('order', 'o')} WHERE ${WINDOW('o.createdat')} GROUP BY 1 ORDER BY 1`
const QUOTES_SQL = `/* analytics:quotes */
  SELECT to_char(l.created_at AT TIME ZONE $3,'YYYY-MM-DD') AS day,
    count(*) FILTER(WHERE ${INCLUDED})::text AS included,
    count(*) FILTER(WHERE classification.is_test=FALSE)::text AS production,
    count(*) FILTER(WHERE classification.is_test IS NULL)::text AS unreviewed,
    count(*) FILTER(WHERE classification.is_test=TRUE)::text AS test,
    count(*) FILTER(WHERE ${INCLUDED} AND l.status='won')::text AS won,
    count(*) FILTER(WHERE ${INCLUDED} AND l.status='lost')::text AS lost,
    count(*) FILTER(WHERE ${INCLUDED} AND l.status IN ${OPEN_QUOTES})::text AS open,
    count(*) FILTER(WHERE ${INCLUDED} AND nullif(trim(l.part_type),'') IS NULL)::text AS missing_part
  FROM public.leads l ${classificationJoin('quote', 'l')} WHERE ${WINDOW('l.created_at')} GROUP BY 1 ORDER BY 1`
const DEMAND_SQL = `/* analytics:demand */
  WITH source AS (
    SELECT l.id,coalesce(nullif(lower(trim(l.make)),''),'unspecified') AS make,lower(trim(l.part_type)) AS part_type,
      to_char(l.created_at AT TIME ZONE $3,'YYYY-MM-DD') AS day
    FROM public.leads l ${classificationJoin('quote', 'l')}
    WHERE ${WINDOW('l.created_at')} AND ${INCLUDED} AND nullif(trim(l.part_type),'') IS NOT NULL
  ), groups AS (
    SELECT make,part_type,count(*)::text AS requests,min(day) AS first_day,min(id)::text AS example_id FROM source GROUP BY make,part_type
  ), chosen AS (
    SELECT *,count(*) OVER()::text AS total_groups FROM groups ORDER BY requests::bigint DESC,make,part_type LIMIT 10
  ), daily AS (
    SELECT make,part_type,day,count(*)::int AS requests FROM source GROUP BY make,part_type,day
  ) SELECT md5(c.make||chr(31)||c.part_type) AS group_key,c.make,c.part_type,c.requests,c.first_day,c.example_id,c.total_groups,
    jsonb_agg(jsonb_build_object('day',d.day,'count',d.requests) ORDER BY d.day) AS daily
    FROM chosen c JOIN daily d ON d.make=c.make AND d.part_type=c.part_type
    GROUP BY c.make,c.part_type,c.requests,c.first_day,c.example_id,c.total_groups
    ORDER BY c.requests::bigint DESC,c.make,c.part_type`
const RISK_QUOTES_SQL = `/* analytics:risk_quotes */
  SELECT l.id::text AS id,l.status,coalesce(l.updated_at,l.created_at) AS observed_at,NULL::timestamptz AS due_at,
    floor(extract(epoch FROM ($4::timestamptz-coalesce(l.updated_at,l.created_at)))/86400)::text AS age_days,count(*) OVER()::text AS total
  FROM public.leads l ${classificationJoin('quote', 'l')}
  WHERE ${WINDOW('l.created_at')} AND ${INCLUDED} AND l.status IN ${OPEN_QUOTES}
    AND coalesce(l.updated_at,l.created_at)<=$4::timestamptz-interval '7 days'
  ORDER BY coalesce(l.updated_at,l.created_at),l.id LIMIT 20`
const RISK_ORDERS_SQL = `/* analytics:risk_orders */
  SELECT o.id::text AS id,o.ordernumber AS reference,o.status,coalesce(o.updatedat,o.createdat) AS observed_at,NULL::timestamptz AS due_at,
    floor(extract(epoch FROM ($4::timestamptz-coalesce(o.updatedat,o.createdat)))/86400)::text AS age_days,count(*) OVER()::text AS total
  FROM public.orders o ${classificationJoin('order', 'o')}
  WHERE ${WINDOW('o.createdat')} AND ${INCLUDED} AND o.status IN ('pending','reserved_pending_fitment','confirmed')
    AND coalesce(o.updatedat,o.createdat)<=$4::timestamptz-interval '7 days'
  ORDER BY coalesce(o.updatedat,o.createdat),o.id LIMIT 20`
const RISK_TASKS_SQL = `/* analytics:risk_tasks */
  SELECT t.id::text AS id,t.status,t.updated_at AS observed_at,t.due_at,t.source_type,t.source_id,
    floor(extract(epoch FROM ($4::timestamptz-t.due_at))/86400)::text AS age_days,count(*) OVER()::text AS total
  FROM public.crm_tasks t
  LEFT JOIN public.crm_record_classifications source_class ON source_class.record_type=t.source_type AND source_class.record_id=t.source_id
  LEFT JOIN public.crm_contacts manual_contact ON t.source_type IS NULL AND manual_contact.contact_key=t.contact_key
  LEFT JOIN public.crm_record_classifications contact_class ON contact_class.record_type='contact' AND contact_class.record_id=manual_contact.id::text
  WHERE ${WINDOW('t.created_at')} AND t.status IN ('open','in_progress') AND t.due_at<$4::timestamptz
    AND source_class.is_test IS DISTINCT FROM TRUE AND contact_class.is_test IS DISTINCT FROM TRUE
  ORDER BY t.due_at,t.id LIMIT 20`
const RISK_CASES_SQL = `/* analytics:risk_cases */
  SELECT c.id::text AS id,c.order_id,c.kind,c.status,c.updated_at AS observed_at,(c.due_on AT TIME ZONE $3) AS due_at,
    floor(extract(epoch FROM ($4::timestamptz-(c.due_on AT TIME ZONE $3)))/86400)::text AS age_days,count(*) OVER()::text AS total
  FROM public.order_ops_cases c
  LEFT JOIN public.crm_record_classifications own_class ON own_class.record_type='case' AND own_class.record_id=c.id::text
  LEFT JOIN public.crm_record_classifications parent_class ON parent_class.record_type='order' AND parent_class.record_id=c.order_id
  WHERE ${WINDOW('c.created_at')} AND c.kind IN ('customer_refund','dispute','support','store_credit')
    AND c.status NOT IN ('settled','resolved','cancelled') AND c.due_on<$2::date
    AND own_class.is_test IS DISTINCT FROM TRUE AND parent_class.is_test IS DISTINCT FROM TRUE
  ORDER BY c.due_on,c.id LIMIT 20`
const UPSELL_SQL = `/* analytics:upsell */
  WITH candidates AS (
    SELECT l.id::text AS id,l.created_at,concat_ws(' ',nullif(l.year,''),nullif(l.make,''),nullif(l.model,''),nullif(l.part_type,'')) AS part,
      count(o.id)::text AS prior_orders,max(o.createdat) AS last_order_at
    FROM public.leads l ${classificationJoin('quote', 'l')}
    JOIN public.orders o ON nullif(lower(trim(o.customer_email)),'')=nullif(lower(trim(l.email)),'')
      AND o.createdat<l.created_at AND ${WINDOW('o.createdat')} AND o.status IN ${PAID}
    LEFT JOIN public.crm_record_classifications order_class ON order_class.record_type='order' AND order_class.record_id=o.id::text
    WHERE ${WINDOW('l.created_at')} AND ${INCLUDED} AND order_class.is_test IS DISTINCT FROM TRUE AND l.status IN ${OPEN_QUOTES}
    GROUP BY l.id,l.created_at,l.year,l.make,l.model,l.part_type HAVING count(o.id)>=2
  ) SELECT *,count(*) OVER()::text AS total FROM candidates ORDER BY prior_orders::bigint DESC,created_at,id LIMIT 20`

const sources = {
  orders: ['public.orders', 'public.crm_record_classifications'], quotes: ['public.leads', 'public.crm_record_classifications'],
  risk: ['public.leads', 'public.orders', 'public.crm_tasks', 'public.crm_contacts', 'public.order_ops_cases', 'public.crm_record_classifications'],
  upsell: ['public.leads', 'public.orders', 'public.crm_record_classifications'],
}
const unavailable = <T>(tables: string[], message: string): AnalyticsSection<T> => ({ status: 'unavailable', data: null, sources: tables, notes: [message] })
const cleanText = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, max)
const stamp = (value: unknown) => {
  const result = new Date(value instanceof Date ? value : String(value))
  if (!Number.isFinite(result.getTime())) throw new Error('Invalid analytics timestamp.')
  return result.toISOString()
}
const recordId = (value: unknown) => { const text = String(value); if (!/^[A-Za-z0-9_-]{1,120}$/.test(text)) throw new Error('Invalid source identifier.'); return text }
const sourceUrl = (type: 'quote' | 'order', id: unknown) => `/admin/${type === 'quote' ? 'quotes' : 'orders'}?recordId=${encodeURIComponent(recordId(id))}`
const sum = (rows: Row[], field: string) => analyticsCount(rows.reduce((total, row) => total + analyticsCount(row[field]), 0))
const population = (rows: Row[]): AnalyticsPopulation => ({ included: sum(rows, 'included'), explicitProduction: sum(rows, 'production'), unreviewed: sum(rows, 'unreviewed'), excludedTest: sum(rows, 'test') })

function errorFor(error: unknown): AnalyticsError {
  if (error instanceof AnalyticsError) return error
  if (error instanceof PortalAccessError) return new AnalyticsError(error.message, error.status, error.code)
  return new AnalyticsError('Analytics could not be read. Check database readiness and try again; no unavailable value is a confirmed zero.', 503, 'ANALYTICS_UNAVAILABLE')
}
interface Dependencies { database: Pick<Pool, 'connect'>; authorize: () => Promise<PortalEmployee>; verify?: typeof verifyPortalEmployee; now?: () => Date }

export function createAdminAnalyticsService(deps: Dependencies) {
  async function authorize() {
    try {
      const actor = await deps.authorize()
      if (!actor.administrator) throw new AnalyticsError('Full administrator access is required for company analytics.', 403, 'FORBIDDEN')
      return actor
    } catch (error) { throw errorFor(error) }
  }
  async function verify(client: PoolClient, actor: PortalEmployee) {
    await (deps.verify || verifyPortalEmployee)(client, actor, false)
    if (actor.source === 'owner') {
      if (!Number.isSafeInteger(actor.sessionVersion) || (actor.sessionVersion ?? -1) < 0) throw new AnalyticsError('Sign in again to verify owner access.', 401, 'AUTH_REVOKED')
      const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1')).rows[0]
      if (!current || Number(current.session_version) !== actor.sessionVersion) throw new AnalyticsError('Your owner session changed. Sign in again.', 401, 'AUTH_REVOKED')
    }
  }
  async function getAnalyticsReport(raw: unknown = {}): Promise<AnalyticsReport> {
    const actor = await authorize(), input = analyticsQuerySchema.safeParse(raw)
    if (!input.success) throw new AnalyticsError('Choose a supported 90, 180 or 365-day observation window.')
    const now = (deps.now || (() => new Date()))(), today = analyticsDay(now), checkedAt = now.toISOString(), days = input.data.days
    const from = shiftAnalyticsDay(today, -days), to = shiftAnalyticsDay(today, -1), params = [from, today, ANALYTICS_TIME_ZONE]
    const report: AnalyticsReport = {
      checkedAt, timeZone: ANALYTICS_TIME_ZONE, currency: 'USD', sourceUrl: '/admin/analytics', status: 'unavailable',
      window: { from, to, days, completedDaysOnly: true },
      scope: { mode: 'operational', label: 'Excludes confirmed test; includes unreviewed', classificationAvailable: false, orders: null, quotes: null },
      summary: unavailable([...sources.orders, 'public.leads'], 'Order and quote aggregates have not been read.'),
      revenue: unavailable(sources.orders, 'Recorded paid-order value has not been read.'), demand: unavailable(sources.quotes, 'Request demand has not been read.'),
      risk: unavailable(sources.risk, 'Observed follow-up signals have not been read.'), upsell: unavailable(sources.upsell, 'Observed customer requests have not been read.'), quality: [],
    }
    let client: PoolClient | undefined, failed = true
    try {
      client = await deps.database.connect()
      // One consistent database snapshot. Savepoints isolate optional missing
      // source tables while PostgreSQL enforces read-only business queries.
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      await client.query("SET LOCAL statement_timeout='3000ms'")
      await verify(client, actor)
      let savepoint = 0
      const attempt = async <T>(section: string, run: () => Promise<T>): Promise<T | null> => {
        const point = `analytics_${++savepoint}`
        await client!.query(`SAVEPOINT ${point}`)
        try { const result = await run(); await client!.query(`RELEASE SAVEPOINT ${point}`); return result }
        catch {
          await client!.query(`ROLLBACK TO SAVEPOINT ${point}`); await client!.query(`RELEASE SAVEPOINT ${point}`)
          report.quality.push({ code: 'SOURCE_UNAVAILABLE', section, message: `The ${section.replace(/_/g, ' ')} source could not be read or validated within its query limit. Its unavailable values are not zero.` })
          return null
        }
      }
      const classification = await attempt('classification', async () => { await client!.query('/* analytics:classification */ SELECT record_type,record_id,is_test FROM public.crm_record_classifications LIMIT 0'); return true })
      if (!classification) {
        report.quality.push({ code: 'CLASSIFICATION_REQUIRED', section: 'scope', message: 'The reviewed CRM classification schema is required. Analytics cannot silently count all records as production when test classification is unavailable.' })
      } else {
        report.scope.classificationAvailable = true
        const orders = await attempt('orders', async () => {
          const rows = (await client!.query<Row>(ORDERS_SQL, params)).rows
          const counts = population(rows)
          rows.forEach(row => { analyticsCount(row.paid_orders); analyticsCents(row.paid_cents); analyticsCount(row.invalid_amounts); analyticsCount(row.awaiting_payment) })
          report.scope.orders = counts; return rows
        })
        const quotes = await attempt('quotes', async () => {
          const rows = (await client!.query<Row>(QUOTES_SQL, params)).rows
          const counts = population(rows)
          rows.forEach(row => { analyticsCount(row.won); analyticsCount(row.lost); analyticsCount(row.open); analyticsCount(row.missing_part) })
          report.scope.quotes = counts; return rows
        })
        if ((report.scope.orders?.unreviewed || 0) + (report.scope.quotes?.unreviewed || 0) > 0) report.quality.push({ code: 'UNREVIEWED_INCLUDED', section: 'scope', message: 'Unreviewed source records are included. Operational does not mean every included record has been confirmed as production.' })
        const invalidMoney = orders ? sum(orders, 'invalid_amounts') : 0
        if (invalidMoney) report.quality.push({ code: 'INVALID_MONEY', section: 'revenue', message: `${invalidMoney} paid-status orders have missing, negative, non-finite or out-of-bound totals. Financial totals and forecasts are unavailable instead of silently dropping their value.` })
        if (orders && quotes && !invalidMoney) {
          const paidOrders = sum(orders, 'paid_orders'), paidCents = orders.reduce((total, row) => total + analyticsCents(row.paid_cents), BigInt(0))
          const data: AnalyticsSummary = { orders: report.scope.orders!.included, paidOrders, paidOrderValue: analyticsMoney(paidCents), quotes: report.scope.quotes!.included,
            quoteWins: sum(quotes, 'won'), quoteLosses: sum(quotes, 'lost'), openQuotes: sum(quotes, 'open'), awaitingPaymentOrders: sum(orders, 'awaiting_payment'),
            averagePaidOrderValue: paidOrders ? analyticsMoney(roundedDivision(paidCents, BigInt(paidOrders))) : null }
          report.summary = { status: 'available', data, sources: [...sources.orders, 'public.leads'], notes: ['Full stored counts in the selected creation-date window, including cancelled orders. Statuses are current at the snapshot; a lead marked won is not a proven paid-order conversion.'] }
        }
        if (orders && !invalidMoney) {
          const orderDays = new Map(orders.map(row => [String(row.day), row])), quoteDays = new Map((quotes || []).map(row => [String(row.day), row]))
          const records = analyticsDays(from, today).map(day => {
            const row = orderDays.get(day), lead = quoteDays.get(day)
            return { day, orders: row ? analyticsCount(row.included) : 0, paidOrders: row ? analyticsCount(row.paid_orders) : 0, cents: row ? analyticsCents(row.paid_cents) : BigInt(0), quotes: quotes ? lead ? analyticsCount(lead.included) : 0 : null }
          })
          const forecast = revenueForecast(records, today, records.find(row => row.orders > 0)?.day || null)
          const data: AnalyticsRevenue = { daily: records.map(({ cents, ...row }) => ({ ...row, paidOrderValue: analyticsMoney(cents) })), forecast, populationStatuses: ['paid', 'shipped', 'delivered'],
            basis: 'Current paid/shipped/delivered order totals grouped by order creation day. USD includes recorded tax/shipping. This is recorded order value, not reconciled revenue, payment-date cash flow, profit or a verified settlement forecast.' }
          report.revenue = { status: forecast.status === 'estimated' ? 'available' : 'insufficient', data, sources: sources.orders,
            notes: ['The 28-day statistical baseline is half the preceding 56-day total: eight-week mean times four weeks. It assumes a stable observed rate and does not model seasonality, stock, cancellations, refunds, costs or market changes. No prediction interval is asserted.', 'Zero-filled days are zero rows in this stored query, not proof that ingestion was complete. Historic payment-state snapshots are unavailable, so a time-correct revenue backtest is not claimed.'] }
        }
        const demand = await attempt('demand', async (): Promise<AnalyticsDemand> => {
          const rows = (await client!.query<Row>(DEMAND_SQL, params)).rows
          const groups = rows.map(row => {
            if (!Array.isArray(row.daily) || row.daily.length > 365) throw new Error('Invalid demand series.')
            const daily = row.daily.map((value: Row) => ({ day: String(value.day), count: analyticsCount(value.count) }))
            if (daily.some(value => !/^\d{4}-\d{2}-\d{2}$/.test(value.day) || value.day < from || value.day >= today)) throw new Error('Invalid demand date.')
            const last28Requests = daily.filter(value => value.day >= shiftAnalyticsDay(today, -28)).reduce((total, value) => total + value.count, 0)
            const previous28Requests = daily.filter(value => value.day >= shiftAnalyticsDay(today, -56) && value.day < shiftAnalyticsDay(today, -28)).reduce((total, value) => total + value.count, 0)
            return { key: cleanText(row.group_key, 240), make: cleanText(row.make, 120), partType: cleanText(row.part_type, 120), windowRequests: analyticsCount(row.requests), last28Requests, previous28Requests,
              changePercent: previous28Requests > 0 && String(row.first_day) <= shiftAnalyticsDay(today, -56) ? Math.round((last28Requests - previous28Requests) / previous28Requests * 1000) / 10 : null,
              forecast: demandForecast(daily, today, String(row.first_day)), sourceUrl: sourceUrl('quote', row.example_id) }
          })
          return { measure: 'quote_requests', groups, totalGroups: rows.length ? analyticsCount(rows[0].total_groups) : 0, limit: 10 }
        })
        if (demand) report.demand = { status: demand.groups.some(group => group.forecast.status === 'estimated') ? 'available' : 'insufficient', data: demand, sources: sources.quotes,
          notes: ['Demand measures recorded quote requests by normalized make and requested part type, not unique customers, purchased units, available stock or proven market demand. Group labels may be shortened; each source link opens one matching enquiry.', 'The ten largest groups are shown; group totals and each selected group series are full-query aggregates. Missing part types do not enter a part-demand group. Statistical baselines require 56 observed days, 16 requests and eight active days; historical error checks need 84 days.'] }
        if (quotes && sum(quotes, 'missing_part')) report.quality.push({ code: 'MISSING_PART_TYPE', section: 'demand', message: `${sum(quotes, 'missing_part')} included enquiries have no part type and cannot be grouped into parts-demand forecasts.` })

        const riskParams = [...params, checkedAt], riskSources: Array<{ key: string; type: AnalyticsRiskItem['recordType']; kind: AnalyticsRiskItem['kind']; sql: string }> = [
          { key: 'risk_quotes', type: 'quote', kind: 'stale_quote', sql: RISK_QUOTES_SQL }, { key: 'risk_orders', type: 'order', kind: 'awaiting_payment', sql: RISK_ORDERS_SQL },
          { key: 'risk_tasks', type: 'task', kind: 'overdue_task', sql: RISK_TASKS_SQL }, { key: 'risk_cases', type: 'case', kind: 'overdue_case', sql: RISK_CASES_SQL },
        ]
        const riskResults: Array<{ items: AnalyticsRiskItem[]; total: number } | null> = []
        for (const source of riskSources) riskResults.push(await attempt(source.key, async () => {
          const rows = (await client!.query<Row>(source.sql, riskParams)).rows
          const items = rows.map((row): AnalyticsRiskItem => {
            const id = recordId(row.id), ageDays = analyticsCount(row.age_days)
            const path = source.type === 'quote' || source.type === 'order' ? sourceUrl(source.type, id)
              : source.type === 'case' ? `/admin/order-operations/${encodeURIComponent(recordId(row.order_id))}#cases`
              : (row.source_type === 'order' || row.source_type === 'quote') && row.source_id ? sourceUrl(row.source_type, row.source_id) : '/admin/crm'
            const reason = source.kind === 'stale_quote' ? `This open enquiry's source record has not changed for ${ageDays} elapsed days. That does not prove the customer was not contacted.`
              : source.kind === 'awaiting_payment' ? `This order is still recorded as awaiting payment/fitment, with no source-record update for ${ageDays} elapsed days. External payment may not be reflected here.`
              : source.kind === 'overdue_task' ? `This CRM task is still open or in progress after its recorded due time (${ageDays} complete elapsed days overdue).`
              : `This customer-facing operational case remains open after its recorded due date (${ageDays} complete elapsed days since that date).`
            return { id: `${source.type}:${id}`, kind: source.kind, priority: source.type === 'case' || ageDays >= (source.type === 'task' ? 7 : 14) ? 'high' : 'medium',
              reference: source.type === 'quote' ? `Quote #${id}` : source.type === 'order' ? cleanText(row.reference || id, 200) : `${source.type === 'task' ? 'CRM task' : 'Case'} ${id}`,
              recordType: source.type, sourceUrl: path, status: cleanText(row.status, 80), observedAt: stamp(row.observed_at), reason, ageDays, dueAt: row.due_at ? stamp(row.due_at) : null,
              suggestedAction: source.type === 'task' ? 'Find this task in CRM and review its due date and owner. A source link opens its linked order/quote when available.' : 'Open the exact source, verify recent work and agree a factual next step. This signal does not authorize sending a message, changing status or issuing money.' }
          })
          return { items, total: rows.length ? analyticsCount(rows[0].total) : 0 }
        }))
        const availableRisk = riskResults.filter((value): value is { items: AnalyticsRiskItem[]; total: number } => value !== null)
        if (availableRisk.length) {
          const items = availableRisk.flatMap(value => value.items).sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1) || b.ageDays - a.ageDays || a.id.localeCompare(b.id)).slice(0, 20)
          const data: AnalyticsRisk = { method: 'operational_followup_rules_v1', churnProbability: null, items, totalMatched: availableRisk.reduce((total, value) => total + value.total, 0), limit: 20 }
          report.risk = { status: availableRisk.length === riskResults.length ? 'available' : 'partial', data, sources: sources.risk,
            notes: ['These are observable follow-up rules, not validated churn predictions or customer-credit assessments. Auto-parts purchases can be episodic; no churn probability or expected repeat-purchase date is invented.', 'Signals cover currently open records created in the selected completed-day window. Counts are signals, not distinct customers: a task and its order can both appear. Twenty highest-priority/oldest signals are shown. When this section is partial, its total covers only sources successfully read; missing components remain unknown.', 'Confirmed test cases and their confirmed-test parent orders are excluded. Linked tasks follow source classifications; unlinked manual contacts follow their own explicit classification. Virtual contact tasks remain unreviewed.'] }
        }
        const upsell = await attempt('upsell', async (): Promise<AnalyticsUpsell> => {
          const rows = (await client!.query<Row>(UPSELL_SQL, params)).rows
          return { method: 'observed_customer_requests_v1', totalMatched: rows.length ? analyticsCount(rows[0].total) : 0, limit: 20,
            items: rows.map(row => ({ id: recordId(row.id), kind: 'repeat_customer_open_request', reference: `Quote #${recordId(row.id)}`, sourceUrl: sourceUrl('quote', row.id), part: cleanText(row.part, 400), priorPaidOrders: analyticsCount(row.prior_orders), lastPaidOrderAt: stamp(row.last_order_at),
              reason: 'An open part enquiry shares an exact normalized email with at least two earlier-created orders currently recorded as paid/shipped/delivered within this observation window.',
              suggestedAction: 'Review the actual enquiry and prior orders, verify customer identity and fitment, then prepare an optional relevant quote. No compatible add-on, stock, margin, customer consent or sale is inferred.' })) }
        })
        if (upsell) report.upsell = { status: 'available', data: upsell, sources: sources.upsell,
          notes: ['These are observed repeat-customer enquiry opportunities, not proven upsells or product recommendations. Exact normalized email is a linking rule and can be shared by multiple people; verify identity in the source.', 'Only prior order creation dates and current paid statuses are known. Actual payment dates, consent and product compatibility are not established. Counts cover the full query; at most twenty candidates are shown.'] }
      }
      const sections = [report.summary, report.revenue, report.demand, report.risk, report.upsell]
      report.status = sections.every(section => section.status === 'unavailable') ? 'unavailable' : sections.some(section => section.status === 'unavailable' || section.status === 'partial') ? 'partial' : 'available'
      await client.query('COMMIT'); failed = false
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      throw errorFor(error)
    } finally { client?.release(failed) }
    // Recheck after releasing the read transaction, so revocation during a
    // long report cannot release company data through an old actor snapshot.
    const current = await authorize()
    if (current.id !== actor.id || current.source !== actor.source || current.sessionVersion !== actor.sessionVersion || current.role !== actor.role) throw new AnalyticsError('Your session changed while analytics loaded. Sign in again.', 401, 'AUTH_REVOKED')
    return report
  }
  return { getAnalyticsReport }
}

export const { getAnalyticsReport } = createAdminAnalyticsService({ database: pool, authorize: () => requirePortalEmployee(true) })
export const analyticsResponseHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
export function analyticsErrorResponse(error: unknown) {
  const problem = errorFor(error)
  return Response.json({ error: problem.message, code: problem.code }, { status: problem.status, headers: analyticsResponseHeaders })
}
