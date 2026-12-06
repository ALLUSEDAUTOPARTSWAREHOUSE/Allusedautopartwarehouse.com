# AUAPW order operations

## Implemented workspace

The native order desk opens at `/admin/order-operations`; limited sales, support, buying and finance staff use `/staff/operations`. An exact order opens at the corresponding `/<orderId>` path. These pages use the existing portal session and source `orders` table. They do not import the reference workbook or create a second set of customer orders.

The shared backend is `lib/order-operations.ts`; client-safe schemas and DTOs are in `lib/order-operations-policy.ts`. `GET /api/order-operations` provides paginated indexes and reports. `GET /api/order-operations?orderId=<exact-id>` provides an authorized detail. `POST /api/order-operations` applies one reviewed operation.

Implemented records include:

- Source customer, shipping and billing details, commercial/residential address type and liftgate requirement. Source line items expose only the expected product fields. A stored canonical `/brands/<brand>/<slug>` path maps to the matching internal product page; missing or unverified paths receive no guessed product link.
- Separate sales owner, invoice author, handling agent, buyer and finance owner, with live department validation for assignments. Recorded sale date, warranty terms, promised mileage, promise notes, invoice state and an explicitly labeled selling-price override remain separate from checkout data.
- Supplier/yard directory with versioned changes, DNC reason and audit. A DNC supplier cannot receive a new PO, purchasing-stage advancement or new recorded charge. Existing recovery, refunds, cancellation and history remain available. Only full administrators can remove the restriction.
- Purchase orders with `draft → sent → confirmed → received`, or cancellation from an active stage. “Sent” is a recorded stage; the operation does not send a message. Expected amount, actual charge evidence, actual refund evidence and difference are distinct fields.
- Separate customer-refund, supplier-recovery, dispute, support and store-credit cases. Each has an individual assignee, recorded reason/notes, due date, promised date where permitted, progress and version. Financial cases have expected, settled, closed-unrecovered and outstanding amounts. Support cases have no monetary balance.
- An immutable evidence ledger. Financial corrections append a matching reversal and preserve the original row. One evidence reference can appear only once per order. A PO payment or case settlement is the ledger entry itself, avoiding a second expense inserted by a separate summary process.
- Transactional audit and request receipts, including server-derived actor ID, current name/role, event time, changed fields, status changes and evidence references. Automatic assignment uses the same audit table.

There is no card number, expiry, CVV, banking credential or payment-secret column in this schema or mutation contract. Reference-sheet payment credentials were not imported. Provider execution and historical evidence are different operations: this workspace records evidence and balances; it does not send money, issue a processor refund, create spendable checkout credit, charge a supplier, or send customer/supplier messages.

## Access and assignment

All access is derived from the current server session and live staff/credential rows. No browser-provided actor, role or grant is accepted. Every write revalidates and locks the staff and credential records inside its transaction. A changed department, inactive account, revoked session or removed full-access grant fails closed.

| Actor | Record scope | Permitted work |
| --- | --- | --- |
| Owner / active staff with All access | All operational orders and related records | Assign staff, edit agreements, manage suppliers and restrictions, manage POs/cases, record evidence and reversals, see financial reports |
| Limited sales | Assigned source orders and assigned support cases | Recorded warranty/mileage/promises/sale date on owned sales orders; individual support cases and notes |
| Limited support | Assigned source orders and relevant assigned support/refund/dispute cases | Support case progress, notes and follow-up; no financial approval, recorded settlement, order cost ledger or GP |
| Limited buying | Assigned buying orders, POs, owned suppliers and assigned supplier-recovery cases | Supplier/PO work and supplier claims; no approval, charge/refund entry, full order GP or customer billing/contact details |
| Limited finance | Assigned financial orders or financial cases | Assigned order financial evidence and reports; approve/settle cases; invoice fields only when the order has that finance owner |
| Limited developer | None | No operational customer or financial records |

Assigned-case access provides the source-order context required to work on the case. It does not grant sales agreement editing. Case types remain checked against the current department, so an old assignment from a former department cannot expose that department’s case records.

Ownership and role conditions are part of SQL before pagination and aggregation. Limited users cannot apply another staff member’s owner filter to broaden their access. Missing and inaccessible exact IDs return the same 404 response. Sales/support do not receive supplier/PO views, full cost ledgers or GP reports. Buying responses omit customer contact/billing data and selling prices. Read-only AI tools use these same scoped service methods and further narrow their returned fields.

## Exact money and profit

Mutations accept decimal strings with at most two decimals, from `0.00` to `99999999.99`; evidence amounts must be positive. Money is parsed using integer arithmetic and stored as integer cents. API output uses fixed two-decimal strings, including signed calculated differences. Floating-point request values, scientific notation, negative evidence and fractional cents are rejected.

The following formulas reproduce the three formula-bar expressions verified on the reference sheet’s November 2022 row 2. That verification establishes these formulas, not every historical row’s correctness.

```text
Total buy = purchase cost + own shipping + additional shipping
GP = selling price − total buy
Final GP = GP − customer refund/dispute − return freight
           − replacement purchase − replacement freight + supplier refund
After additional loss = Final GP − separately recorded additional loss
```

The separate additional-loss column does not silently change the verified worksheet Final GP formula. Closing an unrecovered supplier claim does not add a second purchase expense: that purchase cost was already recorded. Store-credit redemption also stays outside these GP expense categories; it records consumption of an approved internal credit case, not a cash refund or an automatically issued checkout balance.

Expected PO and case amounts are agreements or claims, not expenses or confirmed receipts. Only evidence entries change recorded costs/refunds. Partial settlements cannot exceed the remaining case balance. A linked supplier recovery cannot exceed the linked PO’s recorded unrefunded charges and updates the PO refund summary using the same ledger row. A charge cannot be reversed while its remaining recorded refund would exceed the remaining charges.

When no unreversed base purchase-cost entry exists, individual GP/Final GP/after-loss values are `null`, explicitly incomplete. Aggregate profit includes only orders with such a cost entry. Aggregate sales and buy totals cover all matching accessible orders, so the report includes `ordersWithRecordedCosts` and an explanatory note. These are internal recorded operational figures, not provider-reconciled accounting net profit. The default selling-price basis is the source order total, which can include customer tax/shipping; an explicit operational override is labeled separately and never changes checkout pricing or the source order.

## Write contract

Every mutation includes a UUID `requestId`, integer `expectedVersion`, an action and strict action-specific values. Unknown fields are rejected.

| Action | Expected version | Effect |
| --- | --- | --- |
| `save_order` | Current operational order version; 0 before its first metadata save | Saves responsibilities and permitted agreement/invoice fields |
| `save_supplier` | Supplier version; 0 for a new supplier | Saves supplier details and permitted DNC change |
| `save_po` | PO version; 0 for a new PO | Saves PO agreement, owner and permitted stage |
| `save_case` | Case version; 0 for a new case | Saves type-specific case fields, owner and progress |
| `post_ledger` | Operational order version | Appends evidence under one permitted ledger category |
| `record_po_payment` | PO version | Appends charge/refund evidence and advances PO/profile versions |
| `record_case_entry` | Case version | Appends settlement or unrecovered-balance closure, recalculates progress and advances case/profile versions |
| `reverse_entry` | Operational order version | Appends one equal reversal, recalculates affected parent balances and preserves the original |

Only full administrators change ownership. New limited-user work defaults to that authenticated user where the department is eligible. New administrator POs/cases may remain unassigned for the separate availability-based router. Automatic assignment can advance a record version after save; the UI reloads the confirmed state before the next edit.

All related order writes take the same advisory lock, then lock the source order, profile and affected PO/case. Source orders are read and locked but never overwritten by this service. Financial evidence, parent version/progress, audit and idempotency receipt commit together. An audit or storage failure rolls back all changes. Staff mutation checks also hold live credential locks through commit.

A repeated request with the same actor, ID and parsed payload returns the existing receipt after checking current scope. Reusing the ID with different data returns 409. Concurrent edits with obsolete versions also return 409. After an uncertain commit, the response explicitly instructs the client to retry the exact same request; it does not claim failure or create a new request ID. A new action with the same order evidence reference cannot silently duplicate an existing receipt.

Settlement states are calculated from evidence. Financial cases must be approved before settlements or unrecovered-balance closure. An expected amount cannot drop below recorded settlements/closed balance. Case kind cannot be changed after creation, and supplier/PO links cannot change after financial evidence exists. Purchase orders cannot skip/backtrack stages or change supplier after they leave draft or acquire financial history. Cancelled/refunded source orders retain recovery work but cannot create or advance purchases.

## Reads, limits and unavailable states

Indexes support `view=orders|purchase_orders|cases|suppliers|reports`, literal `q`, `status`, `caseType`, `month=YYYY-MM`, `ownerId` and page. Index pages contain at most 25 rows and return `total`/`hasMore`. Search patterns escape SQL wildcard characters and all values are bound parameters.

Order/report month uses recorded sale date or source creation date; other indexes use record creation month. The report’s scope note explains its basis. Summary cards describe the full accessible workspace rather than silently pretending to reflect each table filter. Per-page order financials are supplied in one grouped query for financial roles, avoiding one detail request per row.

An exact detail caps POs at 100, cases at 100, ledger entries at 200, events at 100 and supplier choices at 200. The response supplies each bound and a truncation flag. There is no claim that a capped list is a complete history. Supplier and case indexes provide separate pagination. Staff choices are bounded to 500 active people for full admins; limited users see only themselves and permitted record-related IDs.

API responses are private/no-store. Mutations require the current exact origin, JSON content type and a streamed body no larger than 64 KiB. The shared strict origin helper preserves actual loopback host spelling when Next normalizes its request URL; it does not trust arbitrary forwarded headers. Anonymous and revoked sessions fail before mutations are parsed. Missing tables/columns produce an explicit unavailable/migration-required error, rather than an empty operational success screen.

The successful POST schedules a bounded routing sweep only after commit. Cache refresh failure cannot rewrite a confirmed save as a rollback. Routing retries use the separately protected cron or an eligible staff heartbeat. The router executes no purchase, payment or message.

## Reviewed migration and rollout

`scripts/order-operations.sql` creates:

```text
order_ops_orders
order_ops_suppliers
order_ops_purchase_orders
order_ops_cases
order_ops_entries
order_ops_events
order_ops_requests
```

`scripts/migrate-order-operations.mjs` runs that SQL in one transaction against an explicitly configured `DATABASE_URL`. The package command is `migrate:order-operations`. Existing source orders, staff/credentials, follow-up assignments and the reviewed staff-access/work-routing migrations are prerequisites. Operations requests perform no runtime DDL.

The migration was authored and locally tested; it was not applied to a live database during implementation. No workbook customer rows, payment credentials, real user accounts, money transfers, supplier messages or live provider calls were created by these tests.

## Verification

`scripts/order-operations.test.cjs` uses an in-memory SQLite adapter for the service’s actual bound SQL, constraints and transactional behavior, with synthetic source orders and live session rows. It covers anonymous/role/assignment isolation, current staff revocation inside a transaction, All-access grant removal, exact decimals/formulas, DNC, PO transitions, partial settlement and reversal, supplier recovery linkage, no double expense on unrecovered balance, store credit, no financial execution, stale edits, concurrent requests, idempotent retry after lost commit acknowledgement, duplicate evidence, audit rollback, missing storage, literal search/month/owner filters and origin/body limits. It also asserts that source orders and original ledger entries are never updated or deleted by service operations.

The adapter is a local behavioral test, not proof of a live PostgreSQL migration or external provider integration. The full repository typecheck, build and unauthenticated production smoke are separate rollout gates; authenticated live-account validation requires the approved environment and its migrations.
