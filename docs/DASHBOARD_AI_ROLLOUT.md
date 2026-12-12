# AUAPW dashboard AI, assigned work and activity reporting

Prepared on 28 November 2026 for the separate branch `feature/auapw-dashboard-ai-workflows-20261128`, based on `29c6eb494a5232c5590caf58965d1569b64295c9`. This is a new change set. PR #309 is an existing model-routing prerequisite, not the PR being reused or edited.

## What is implemented

The assistant remains inside the existing AUAPW dashboard. The existing administrator assistant, `/admin/ai-workflows`, product editors, knowledge pages and staff portals share a reusable interface, with role-specific server endpoints and tools. The selector retains the deployment default, OpenAI GPT-4o mini, Claude Sonnet 4.5 and Claude Haiku 4.5, and adds catalog-verified GPT-6.2 Sol/Astra and Claude Sonnet/Haiku 5.5 through the existing AI Gateway integration. Browser requests can select only these exact presets; changing a model never expands account permissions or tools. The default still comes from `lib/ai/model-config.ts`. See [ASSISTANT_MODELS.md](./ASSISTANT_MODELS.md).

| Area | Working behavior in this change |
| --- | --- |
| Products | Storefront-style product editing, private drafts, exact inventory/publication links, price/gallery/stock changes, explicit publish/unpublish, and versioned publishing audit. |
| Reports | Dated business/operations evidence, recorded-work reports, and AI Analytics with transparent demand/paid-order-value baselines, observable customer risk, repeat-customer open enquiries and home insights. Each result includes its data window, source and availability limits. |
| Sales and leads | Lead/order recommendations, assigned staff work, exact record links, and recorded workflow outcomes. |
| Orders | Recorded order lookup and audited status saves; source status remains distinct from staff-reported outcomes. |
| Support | An assistant embedded in the support portal, restricted to the signed-in person's currently assigned order/lead data and, for support staff, exact assigned chat history. Human chat replies use an explicit send control. |
| Buying and cases | Native supplier/DNC registry, assigned purchase orders, recorded charges/refunds, customer-refund/dispute/support/store-credit cases, partial settlement balances and immutable correction evidence. Provider purchasing, payment-dispute execution and public-review feeds remain separate integrations. |
| Content | Structured listing, buyer-guide, FAQ and enquiry-page drafts; optional enum-only AI layout; demand backlog; explicit approval; preserved private product edits; public guide publish/unpublish; response templates and durable audit. |
| Parts knowledge | 27 starter guidance articles plus a managed FAQ/knowledge editor, private drafts, explicit publication, department audiences, brand/category search and read-only AI retrieval. |
| Internal brand catalog | Published brand counts, searchable products and exact storefront-style product detail within the staff portal. Existing administrator brand pages open internal product editors. |
| Users | Name/email/role and Limited/All access in the admin directory; Create user & send invitation by default; email-only Limited creation from the admin form or a clear current AI command; Pending/Accepted/Failed to send plus resend, refresh, revoke and expiry states. Secure individual setup, audited access changes, saved AI previews and live session/invite revocation. |
| Portal design | Shared admin/staff navy and steel theme, decorative automotive SVG and subtle grid, opaque cards/forms/tables, readable frozen columns, light/dark modes, keyboard focus, skip links and reduced-motion support. |
| CRM | Contact/lead/follow-up indexes with exact email/unique-phone matching, ambiguous/stale review, explicit test scopes, default-off daily internal sync and due-work reporting, plus a spreadsheet order desk with 41 visible admin columns, filters, current-page CSV and exact internal record links. Per-order responsibilities, promises, purchasing, cases and recorded-cost profit use original commerce identities. |
| Phone and email | JustCall call metadata and Resend sent/received/domain indexes with configuration status, explicit connection checks and pagination. |
| Marketing | Recorded investment/expense ledger, separate multi-currency provider spend, Google/Meta account checks, automatic read-only spend sync, and reviewed existing-budget changes. |
| Fulfillment | Assigned tracking updates, immutable shipment history, customer-visible timelines, default-off automatic email and a durable notification outbox with safe handling of uncertain results. |
| Availability and assignment | Available/Away controls, session-bound visible-tab heartbeats, audited automatic lead/order/chat assignment, and separate least-workload routing of buying, supplier-recovery, support and finance cases. |
| Development | Saved administrative development/regression/upgrade plans and staff planning guidance. Checks remain `not_run`; this dashboard runtime has no repository execution or deployment runner. |

Department and access level are separate. Sales, Support, Buying, Finance and Development keep their permitted workspaces under Limited access. An explicitly reviewed All-access grant opens the full dashboard through that user's individual staff login; owner password operations remain owner-only. The AI can prepare an exact access preview but cannot approve that saved command. The ordinary admin creation form defaults to **Create user & send invitation**: it persists the profile, then sends the secure setup invitation and retains the saved user ID if delivery fails. The underlying profile API and saved AI profile command remain profile-only.

The new **Create user by email** form and a recognized current admin command such as `Create user person@example.com` use the same protected provisioning service. They require only an email, default to Sales / Limited and retain one profile and invitation receipt across exact retries. The model cannot change the bound recipient or grant. Existing email conflicts, revoked authority, intervening changes and unknown delivery outcomes are handled explicitly. Staff assistants have no user-creation tool. **Accepted** means completed password setup; email-provider acceptance remains **Pending** and does not claim inbox delivery. See [EMAIL_ONLY_STAFF_PROVISIONING.md](./EMAIL_ONLY_STAFF_PROVISIONING.md), [STAFF_ACCESS.md](./STAFF_ACCESS.md) and [ADMIN_COMMAND_WORKFLOWS.md](./ADMIN_COMMAND_WORKFLOWS.md).

The shared Intelligence navigation links to AI Analytics, AI CRM, CRM sync & matching, Content studio and the in-portal assistant. Both existing dashboard homes include the same periodically refreshed, read-only insights panel. These are native Next.js routes in the actual repository, not `.dc.html` or `canvas.json` prototype files.

### Example dashboard commands

- `Create user person@example.com` — directly creates a Limited Sales account and attempts its invitation from this explicit current admin request.
- “Create a sales agent profile for [name] with email [email]. Show the exact preview for review.”
- “Find the staff member with email [email], then prepare a role change to support team.”
- “Prepare All access for staff ID [id], showing the exact permissions before I approve.”
- “Show the last 90 completed days of analytics, explain the forecasting method and identify missing evidence.”
- “Report CRM matching runs, ambiguous records and confirmed test-record scope.”
- “Show Content studio approval status and the most frequent recorded parts enquiry topics.”
- “Show overdue CRM follow-ups and recorded lead stages, with source links and sample limits.”
- “Report recorded investment, manual expenses and synchronized ad spend for [date range]. Keep currencies and overlapping cost sources separate.”
- “Check the phone/email configuration and show the returned provider connection status.”
- “Report shipment Auto mode, accepted notifications and updates needing review. Do not infer inbox delivery.”
- “Show recorded opens, confirmed outcomes and unable-to-proceed outcomes by account, with timestamps and source links.”
- “Review my assigned leads and suggest the next follow-up from the recorded facts.”
- “Search the approved engine/transmission guidance for this question, then open the exact article and cite the internal source.”
- “Show the Ford products recorded in our catalog. Identify missing fitment evidence before recommending a unit.”
- “Report which sales and support users are available for automatic assignment and the current unassigned backlog.”
- “Open this exact order's purchasing, refund cases and recorded-cost profit. Identify missing evidence and the responsible team member.”
- “Prepare a regression plan for the order-status workflow and show which checks have not run.”

Examples require the operator to provide actual intended identities. They do not pre-create demonstration staff or customer records.

## Record access and reporting

The sales portal previously called company-wide order, quote and customer queries. It now revalidates the staff session and applies active staff identity and assignment conditions in SQL before limiting records. Each tab has 50-record pagination. Customer summaries aggregate only assigned records, even when another agent handles orders for the same customer. Search and the next-page control do not widen that scope. A storage error is shown as unavailable rather than an empty workload.

Staff order projections omit invoice, email-verification and payment-session tokens. Line items contain only the explicitly supported product/price fields. Malformed omitted items are disclosed in the interface. Developer staff cannot query customer records or customer-record activity through the new endpoints.

On order and quote cards, **Open work record & report outcome** records the verified account, exact record reference and database time. Operators can report `confirmed`, `unable`, `follow_up`, `in_progress` or `closed`. These assessments do not mutate an order/lead status. Retry IDs preserve the exact original event after an uncertain response; mismatched payload reuse is rejected.

Both existing admin status-save entry points now lock the source record and commit its change and `source_status_saved` event in one PostgreSQL transaction. Missing records and audit failures roll back. An uncertain commit response is reported as uncertain. Existing email actions run only after the source transaction succeeds; tests mock delivery and send no customer messages.

`/admin/activity` provides aggregate event counts, per-account distinct-record outcome counts and the latest 200 dated events with exact order/lead links. Agent lists are limited to 100 accounts; aggregate counts use recorded history. The measurement start is the earliest recorded event, not a reconstructed historical installation time. A record may have different reported outcomes at different times; these lifetime counts are not current status or payment verification. A shared administrator login identifies that account, not the human behind it.

## Required database rollout

Use an isolated preview database first. The scripts use the `DATABASE_URL` already supplied to their process; they do not retrieve, print or embed a production connection string.

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm run migrate:staff-access
corepack pnpm run migrate:admin-commands
corepack pnpm run migrate:record-activity
corepack pnpm run migrate:crm
corepack pnpm run migrate:crm-activity
corepack pnpm run migrate:crm-justcall
corepack pnpm run migrate:marketing-finance
corepack pnpm run migrate:fulfillment
corepack pnpm run migrate:product-editor
corepack pnpm run migrate:work-routing
corepack pnpm run migrate:knowledge
corepack pnpm run migrate:order-operations
corepack pnpm run migrate:crm-sync
corepack pnpm run migrate:content-studio
corepack pnpm test
corepack pnpm run lint
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run test:production
```

Review every SQL file before applying it to the intended environment. Existing commerce and staff schemas must already be ready. The staff-access migration adds Limited access by default and stops on duplicate normalized staff emails rather than deleting or merging identities. The activity migration creates activity storage, explicitly ensures the existing assignment table shape, and indexes staff assignment lookup, numeric lead-key joins and activity timelines. Orders reuse their existing text primary-key index. Index creation scans existing tables and should be scheduled appropriately for their size. The runners use transactions; these are ordinary indexes, not `CONCURRENTLY` builds.

Existing commerce tables must already contain the documented status, notes, quote amount, customer status note, status history and update-time columns. The new audited save path does not perform a broad runtime invoice-token backfill. Apply the activity migration before enabling the new status-save code: unavailable audit storage deliberately prevents an unrecorded save. CRM, marketing and fulfillment have separate additive tables and audit storage. No migration was run against a live database during development.

Configure the existing administrator/staff authentication, preview database, public URL and AI Gateway credentials in the intended environment. Do not give a preview deployment production write credentials merely to make a smoke test pass. The environment metadata response available during this review was truncated; it did not establish presence, absence or validity of the required AI Gateway production credential.

See [ADMIN_ANALYTICS.md](./ADMIN_ANALYTICS.md), [CRM_SYNC.md](./CRM_SYNC.md), [CONTENT_STUDIO.md](./CONTENT_STUDIO.md), [COMMUNICATIONS.md](./COMMUNICATIONS.md), [NATIVE_CRM.md](./NATIVE_CRM.md), [ORDER_OPERATIONS.md](./ORDER_OPERATIONS.md), [OPERATIONS_ASSISTANTS.md](./OPERATIONS_ASSISTANTS.md), [MARKETING_FINANCE.md](./MARKETING_FINANCE.md), [FULFILLMENT.md](./FULFILLMENT.md), [PRODUCT_EDITOR.md](./PRODUCT_EDITOR.md), [WORK_ROUTING.md](./WORK_ROUTING.md) and [KNOWLEDGE_LIBRARY.md](./KNOWLEDGE_LIBRARY.md) for exact settings, request contracts and release checks. The new `.env.example` entries are placeholders, not credentials. Marketing automatic sync, automatic work assignment and shipment Auto mode default off. Daily fallback schedules are 18:50 IST for fulfillment, 18:55 IST for lead/order/chat routing, 19:00 IST for PO/case routing and 19:05 IST for marketing (13:20, 13:25, 13:30 and 13:35 UTC respectively). A saved tracking event schedules an immediate attempt for its own queued email; eligible presence heartbeats and new-work events trigger bounded routing sweeps. Deployment, valid credentials and explicitly enabled settings are required before those jobs can operate.

Available staff must explicitly choose Available, keep a dashboard tab visible, send a heartbeat within 90 seconds and have interacted within five minutes. The client sends timing and visibility signals, not keystroke contents or screenshots. The router assigns unassigned leads/orders to eligible sales users and chats to eligible support users by current workload, preserves existing owners and records each assignment. Presence is an availability signal, not proof of productivity or a physical screen being on.

The knowledge library contains operational guidance, not an exhaustive licensed interchange database. Current catalog records supply saved prices and stock fields; an article cannot establish compatibility, unit mileage, a diagnosis, supplier availability, warranty eligibility or a delivery date. Sales/support drafts must reflect verified records. Managed company policies can be added through the editor and are visible to selected departments only after publication.

## Website and hosting findings

Source review covered the existing product/quote/checkout routes, admin order and sales workspaces, staff authentication and assignments, assistant/model configuration, activity links and build workflows. It found and fixed six existing checkout/chat/sidebar lint issues without disabling rules. A source review and local build do not establish successful live payment, invoice delivery, customer login or provider authentication.

Follow-up comparison with the user's old workbook and the corrected PartsCentral reference exposed two additional defects: an active random VIN decoder and an unused checkout endpoint using simulated prices. The VIN route now uses bounded official NHTSA data with explicit unknown/error states, and the obsolete checkout returns 410 without a payment call. Product FAQ/shipping guidance has also been narrowed to supported source labels and exact-order verification where policy sources conflict. See [VIN_DECODING.md](./VIN_DECODING.md), [CHECKOUT_ENDPOINT_RETIREMENT.md](./CHECKOUT_ENDPOINT_RETIREMENT.md) and [REFERENCE_WORKFLOW_REVIEW.md](./REFERENCE_WORKFLOW_REVIEW.md).

The workbook review verified headers and three sampled financial formulas, not historical totals or formula consistency across all records. The new order desk implements those verified purchasing, supplier-recovery, customer-refund and per-order profit workflows in AUAPW's own portal. Monthly records are filtered views of canonical orders; the historical workbook rows have not been imported, and its ambiguous duplicate headings require a reviewed mapping. See [ORDER_OPERATIONS.md](./ORDER_OPERATIONS.md). PartsCentral's private dashboard was not inspected; the implementation uses AUAPW's own code, the verified worksheet structure and public reference patterns.

The public storefront returned HTTP 402 with **“This deployment is temporarily paused.”** All three Vercel project checks on the starting commit reported **“Account is blocked.”** The green aggregate check said **“No required projects to validate”**; it was not a successful deployment. A normal preview deployment request on 28 November established the exact current blocker: **`402 resource_creation_blocked` — the Vercel account is suspended and requires a valid payment method to reactivate**. No deployment was created or build started by that request. The account owner must resolve that billing requirement before the existing company project can deploy. See [AI_AGENT_ACTIVATION.md](./AI_AGENT_ACTIVATION.md).

The earlier recovered Cloudflare staging bundle is a separate TanStack/Workers/D1 application. The specified GitHub repository is Next.js/PostgreSQL. The separately verified Cloudflare admin preview is not a deployment of this Next.js branch, and this PR does not change the staging Worker or claim to have found its exact original source repository.

### Private interactive review

[Open the AUAPW CRM private review](https://auapw-crm-review-20261128.auapw-1602.chatgpt.site/). The owner-private publication requires the owner's ChatGPT sign-in. It presents the actual dashboard Insights, AI Analytics, CRM, matching review, Content studio, order-desk, Users & access and email-only invitation components, plus the shared portal design and AI team interface review with clearly labeled synthetic records and browser-memory actions. Reloading resets those sample changes. It does not connect a production database, send invitations, issue credentials, invoke an AI provider or perform financial actions.

Browser verification covered creating a sample Buying user with Limited access, showing Pending, revoking that invitation to show Revoked, opening an exact sample order, reviewing a change and saving the next record version. The updated review also verified email-only Sales / Limited creation, a factual Pending receipt, read-only status refresh, directory visibility, separate Support interface and light/dark portal rendering. The latest browser pass also verified dashboard insight navigation, analytics section anchors, the demand-backlog-to-template flow, separate approval/publication receipts, the exact local published guide and ambiguous-match review controls. These checks demonstrate the interface. The Next.js/PostgreSQL backend and secure real invitation lifecycle are implemented in PR #310 and still require the environment rollout below.

## Verification and release boundary

The untouched starting commit reproduced 8 failing tests out of 96. Outdated fixture imports/source assertions were repaired while preserving behavior assertions. The completed suite passes **671 tests with 0 failures**. Coverage includes the new sourced-content lifecycle, exact-request recovery, analytics scope/calculations, internal matching/classification, scheduled sync and product authorization races, as well as live staff access/revocation, invitation replay and delivery/setup states, private setup-link handling, command ownership and approval, source status auditing, CRM, spreadsheet profit calculations, PO/DNC rules, partial case settlements and immutable reversals, provider response validation, exact marketing amounts and concurrent budget handling, fulfillment outbox states, product draft/publication propagation and checkout freshness, multi-tab availability and concurrent assignment, assigned chat replies, private knowledge drafts, department retrieval, model selection, VIN response validation, retired checkout behavior, product-help consistency and browser UI behavior. Repository lint passes with **0 errors and 31 advisory warnings**.

The complete Eve + Next.js production build, generated route types and direct TypeScript check pass locally. The smoke test found that the previous web-only build omitted the Eve server output required by `next start`. `scripts/build-production.mjs` now builds Eve before Next.js outside Vercel; on Vercel, the existing `withEve` service graph retains its separate Eve build. A failed runtime build stops the pipeline. Generated runtime output is excluded from source control and lint.

The expanded startup test also reproduced Next.js normalizing a `127.0.0.1` request URL to `localhost` while preserving the actual browser Origin and Host. Strict mutation guards now share a helper that recovers only a validated original loopback Host with the same scheme and port. It rejects missing or mismatched origins, gives the actual Host precedence over the normalized URL and never trusts arbitrary forwarded headers. Public-domain matching remains exact. Tests exercise the installed `NextRequest` and authenticated transport behavior, not just a plain Request approximation.

Both production servers started and all **66 HTTP smoke probes passed**: login/health availability, admin/staff redirects, HTTP 401 from protected administrative, invitation, activity, AI, CRM, order-operations, communications, marketing, fulfillment, routing, knowledge, internal catalog and Eve routes without credentials, HTTP 404 for an invalid public guide, HTTP 410 from the retired checkout, and HTTP 400 from an invalid same-origin VIN request. The smoke process terminated both servers and recorded the results. It sent no cookies, authorization headers, model messages or valid VINs. Build-time warnings identify the lack of real authentication configuration in the local verification environment; no production secrets were copied into it. Database behavior tests use local SQLite fixtures with explicit PostgreSQL syntax/transaction adapters; they do not establish that the PostgreSQL migrations were applied successfully to a real environment. These checks also do not establish an authenticated production login, provider authentication, email delivery or live model response.

The GitHub build verification workflow runs regression tests, lint, generated route type checks, the complete production build and the production startup/authentication smoke test. All seven root-project workflows use Node 24, matching Eve's declared Node >=24 requirement, the Vercel project runtime, and the local Node 24.22.3 verification. This also supports the SQLite-backed access-control fixtures. Release still requires the reviewed migrations, correct environment configuration, an unblocked hosting account, and an authenticated preview smoke test with an authorized test identity. The implemented shipment email workflow sends only after configuration and explicit Auto mode enablement. No live customer messages, provider budget writes, financial transfers, purchases or refunds were executed by this development work. AI has no self-deployment or unrestricted execution capability.
