# AI Analytics & Insights

The native `/admin/analytics` workspace reads actual AUAPW commerce and operational records. Its numbers are calculated by the server. The embedded assistant can read the same evidence through `getAnalyticsReport` and explain it; the model does not supply missing numbers or generate an unvalidated customer-risk probability.

The API is `GET /api/admin/analytics?days=90`, with supported windows of 90, 180 or 365 completed calendar days in `America/Chicago`. Today is excluded from aggregate creation-date windows to avoid comparing partial and complete days. The report carries exact observation, training and forecast dates, a checked timestamp, USD currency, source tables and internal evidence links. Read responses are private and not cached.

## Data and test-record scope

The runtime commerce sources are `public.orders` and `public.leads`. The former uses `createdat`, `status`, `totalamount` and current order metadata; the latter uses `created_at`, `updated_at`, `status`, `part_type`, make and vehicle fields. These are the tables written by the actual checkout/quote flows, rather than an alternative ORM schema.

All analytics use **Operational: excludes confirmed test; includes unreviewed** scope. They join `public.crm_record_classifications` by the exact source type and ID. Only explicit `is_test = TRUE` records are excluded. Explicit false means confirmed production. Null or no classification row means unreviewed and remains included. The report provides included, confirmed-production, unreviewed and excluded-test counts separately for orders and leads in the observation window. It never infers test data from names, email addresses, low amounts or apparent examples.

The reviewed `scripts/crm-sync.sql` classification migration must be applied in the intended database before analytics can establish this scope. Missing classification storage makes dependent sections unavailable with null data. It does not silently treat every record as production. The analytics service does not run a migration or change source classifications.

Operational cases are excluded when either their own case classification or their actual parent order is confirmed test. A production classification on a case cannot override a test parent. CRM tasks with a source order/quote follow that source's classification. Unlinked tasks for a manual CRM contact follow the manual contact UUID's classification. Virtual contact tasks with no authoritative single source remain unreviewed; matching text or a shared email does not propagate classification.

## Recorded business summary

The summary counts all included orders created in the window, including cancelled orders, and reports current paid-status order count/value, quote count, current won/lost/open quote counts and currently awaiting-payment/fitment orders. A lead marked won is not presented as a proven order conversion.

Paid-order value means the recorded `totalamount` of orders currently marked `paid`, `shipped` or `delivered`, grouped by their **creation date**. It includes recorded tax and shipping. It is not bank settlement, cash received on that date, reconciled revenue, gross profit or net income. There is no reliable complete payment-settlement-date history in this source. Confirmed fitment alone does not count as paid.

Money is accumulated in integer cents and formatted as exact decimal USD strings. BigInt arithmetic preserves values beyond JavaScript's safe floating-point integer range. Average order value uses half-up rounding to cents. Missing, negative, non-finite or totals outside the declared per-order bound invalidate financial totals and forecasts; the service does not silently omit their value and present a lower complete total. Other independent analytics remain available.

## Parts request forecasting

Demand means **recorded quote requests**, grouped by normalized make and requested part type. It is not unique demand, purchased units, fulfilled orders, available inventory or total market demand. Different requests from the same customer still count as requests. Missing part types remain in quote totals but cannot enter a parts-demand group.

The workspace shows the ten largest groups by full observation-window request count. Their history is aggregated across all matching stored records, rather than calculated from a sample. Each group links to one actual matching enquiry; that example is not the whole dataset. Display labels can be shortened without merging their distinct group keys.

The statistical baseline uses the preceding **56 completed days**, equivalent to eight consecutive seven-day periods. Its next-28-day estimate is the eight-week mean multiplied by four weeks, or half the preceding 56-day count. This is a transparent rate estimate, not a trained AI model. Eligibility requires:

- An observed group record on or before the start of the 56-day training window.
- At least 16 requests during that window.
- Requests on at least eight distinct days.

Insufficient evidence yields a null estimate and explicit reasons. The change percentage compares the last 28 days with the previous 28 only when history reaches the comparison window and the denominator is positive. A zero prior period does not produce an infinite growth claim.

Where at least 84 observed days and sufficient observations exist, four rolling one-week holdouts test the same eight-week-mean rule. Each prediction uses only the preceding eight weeks, then compares it with the next observed week. The reported mean absolute error is in **requests per week**. It is historical error, not a confidence interval or a guarantee. Current test classifications apply retrospectively to that history. No prediction interval is asserted.

## Revenue outlook

The outlook uses the same trailing eight-week mean to estimate the next 28 days of **recorded paid-order value under a stable-rate assumption**. It requires 56 observed calendar days of order history, at least 20 current paid-status orders in the training window and at least eight active order-creation days. Insufficient evidence produces a null estimate.

This baseline does not model seasonality, promotions, stock constraints, cancellations, refunds, cost changes or market shifts. Historical current-status data cannot establish what payment state was known at each past forecast date. The report therefore explicitly marks a time-correct revenue backtest as unsupported instead of performing a leaking retrospective calculation and calling it validated.

Zero-filled series days mean there are no qualifying stored rows on those dates. They do not certify that every upstream sale or enquiry was captured. Neither the time span nor the minimum count thresholds establish data completeness or a business guarantee.

## Customer risk and upsell review

Risk signals are explicit operational rules:

| Signal | Recorded condition |
| --- | --- |
| Stale enquiry | A new/contacted/quoted lead has no source-record update for at least seven elapsed days. |
| Awaiting payment/fitment | A pending, reserved-pending-fitment or confirmed order has no source-record update for at least seven elapsed days. |
| Overdue CRM task | An open/in-progress task has passed its recorded due timestamp. |
| Overdue customer-facing case | An unresolved refund, dispute, support or store-credit case has passed its recorded due date. |

Case signals are high priority. Tasks become high priority at seven elapsed days overdue, and stale enquiries/orders at fourteen elapsed days. These are transparent sorting rules, not learned probabilities or claims of misconduct. No source update is not proof that no conversation occurred. Auto-parts purchasing is episodic; the system does not invent a churn probability or expected repeat-purchase date.

Signals cover currently open records created in the selected completed-day window. Twenty examples are shown, sorted by priority and age, while SQL returns the full matching count. Counts are signals rather than unique people: a task and its order can both appear. A partial section reports only sources successfully read and identifies missing components as unknown.

Upsell review identifies a real open enquiry whose exact normalized email matches at least two earlier-created orders currently marked paid/shipped/delivered in the same observation window. It reports those counts and dates, not a purchase propensity. An email can be shared; staff must verify the customer. These are follow-up opportunities, not proof of an upsell, compatible accessories, inventory, margin or permission to contact the customer. No message is sent and no product is added automatically.

Lead/order links open existing exact `recordId` routes. Cases open the exact parent order's cases section. Linked CRM tasks point to their actual source order/quote; unlinked tasks show their UUID and point to the CRM workspace, which currently has no task-specific deep link. The UI must not describe that workspace link as an exact task opener.

## Authorization, failures and AI interpretation

Company analytics require current owner or All-access staff administrator authority. Limited department users do not receive global customer or financial analytics. The service verifies current live staff/credential metadata and owner session version, reads a single PostgreSQL `REPEATABLE READ READ ONLY` snapshot, then rechecks the authenticated actor after releasing the transaction before returning data.

Each source query has a three-second PostgreSQL statement timeout. Savepoints isolate optional missing/failed tables without aborting successful source sections. Unavailable data is null; a successful empty query can produce a genuine stored zero. Raw database errors, freeform customer notes, email addresses, payment tokens and credentials are not returned.

The assistant receives the same aggregates and methodology, with at most 14 daily points, ten demand groups, ten risk signals and ten opportunity references. These sample limits do not shrink the aggregate population. It must distinguish observed facts, statistical estimates, rule-based signals and suggested actions. The tool cannot write records, send messages, buy stock, change access, issue refunds or move money.

The feature works as a deterministic analytics report without an AI provider. Model interpretation is optional and uses the existing authenticated model setup; a consumer ChatGPT/Claude subscription is not an application API credential.

## Verification

`scripts/admin-analytics.test.cjs` executes the actual aggregate, scope, risk and opportunity SQL against an in-memory SQLite fixture with narrow PostgreSQL date/cast/JSON syntax adaptation. It verifies confirmed-test exclusion, unreviewed inclusion, parent-case and linked-task scope, full counts with bounded examples, exact values, missing-schema/source failures, money-quality failures, immutable read transactions, current authorization, revocation during a report, strict HTTP queries and AI output minimization. Pure calculation tests cover Chicago calendar/DST boundaries, insufficient histories, exact-cent arithmetic and rolling-holdout error under changing demand. No production database, provider inference or external message is used by these tests.
