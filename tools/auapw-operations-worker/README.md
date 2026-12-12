# AUAPW unified operations portal

This directory contains the native Worker application for the existing AUAPW
operations portal, including its knowledge library, private article editor,
complete-text import, and revision history. The intended Worker identity remains
`auapw-admin-preview`. Its review URL is
`https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin`.

The code and local checks in this directory do not by themselves establish which
version is live. The deployment owner records the actual rollout and verification
separately. The existing staging authentication service and source application
remain the authority for this portal's accounts and business records.

## One native workspace

The portal keeps its existing orders, leads, inventory, customer, staff, supplier,
support, dispute, return, refund, chat, enquiry, and CRM-record workspaces. Its
thirteen workspaces use fixed metadata and parameterized source queries. Permitted
columns, searching, pagination, column controls, export, record details, related
rows, internal notes, assignments, and explicit workflow outcomes remain in the
same application.

The Knowledge navigation opens the library, FAQs, rebuttals, history playbooks,
and administrator authoring tools inside this portal. The generated reference
collection contains **127 articles across 16 categories**, including **59 FAQs,
33 rebuttals, and 17 history playbooks**. These collections can overlap category
views. Source-controlled starters are operational guidance; their labels do not
represent verified inventory, customer history, warranties, or completed work.

`scripts/generate-knowledge.mjs` reads the canonical repository sources
`lib/knowledge-starters.ts` and `lib/knowledge-policy.ts`, validates the source,
and writes `src/knowledge-data.js` with a SHA-256 of the starter source. Built-in
references are immutable. An administrator may copy one into a separately saved
private draft.

## Authentication and storage boundaries

| Binding | Purpose | Behavior in this portal |
| --- | --- | --- |
| `STAGING` | Existing staging Worker | Existing account/key sign-in, session checks, password and two-factor setup, throttling, renewal, and logout |
| `READ` | Existing staging business database | Application uses this binding only for parameterized business-record reads; knowledge never queries or writes it |
| `IDENTITY` | Explicit alias of the existing authoritative staging database | Administrator-only, create-only team provisioning; inserts are limited to `users`, `audit_log`, and `portal_user_creation_requests` |
| `OPS` | Operations database | Workflow activity, assignments, assistant jobs, settings, and the two new knowledge tables |
| `AI` | Existing inference binding | Existing department-assistant configuration remains unchanged |
| `AI_QUEUE` | Existing durable work queue | Existing bounded assistant-job execution and retry behavior |

Every protected route checks the existing staging session. Required password or
two-factor setup blocks access. Mutations additionally require a same-origin
request and the existing CSRF cookie/header pair. Browser-supplied account IDs
or roles do not establish authority. Existing shared-key sessions retain their
shared identity; individual attribution requires an individual staging account.

`READ` and `IDENTITY` deliberately refer to the same existing staging database,
while `OPS` remains a separate operations database. Their application paths have
different responsibilities: record browsing remains read-only, and the identity
path provisions new team accounts using the existing sign-in system's password
format and security policy. It does not update or delete existing accounts,
change their passwords or roles, or mutate source business records.

Knowledge maps the existing Worker roles explicitly:

| Existing role | Published guidance | Drafts, upload, publishing, history |
| --- | --- | --- |
| `sales` | Articles for `sales_agent` | Unavailable |
| `staff` | Articles for `support_team` | Unavailable |
| `manager` | All published departments | Unavailable |
| `admin` | All published departments | Available |

Finance-only and buying-only managed text is not granted to generic staff.
Accounts and access grants from the separate Next.js dashboard are not migrated
or silently linked. A role downgrade or failed session check must clear private
knowledge state in the browser as well as deny further server access.

## Exact text, drafts, publication, and history

The editor stores draft content separately from published content. Saving a draft
leaves the current publication intact. Publishing requires an explicit review of
the complete article and audience; unpublishing immediately removes the managed
article from permitted staff search and exact published reads. History retains
the full saved document, actor, action, time, previous version, and saved version.

Text import accepts UTF-8 `.txt`, `.md`, `.csv`, and `.json` files up to **1 MiB**.
It preserves literal text, including byte-order-mark text, spaces, line endings,
and CSV/JSON syntax. The client splits text into at most **128 ordered sections**
of at most **12,000 UTF-16 text units**, retaining every unit. A single edited
article supports up to **24,000 text units**. Each section is saved as a private
draft with its own stable request UUID; the client verifies exact returned text
and the combined original SHA-256. Import does not automatically publish.

Knowledge POST bodies are streamed with a **98,304-byte** limit. They must be JSON
objects with the allowlisted action fields. Failed or uncertain acknowledgments
retain the exact request UUID and payload for a safe retry. Saving uses a D1
atomic batch containing the conditional article update and its audit receipt.
A stale version, missing audit insert, or conflicting request UUID rolls back
the write. The same actor and payload can recover the original immutable receipt
after an acknowledgment is lost.

Published search is paged at 20 items, with audience and collection filters
applied before managed-result pagination. If knowledge storage is absent,
built-in reads remain available with `storageReady: false`; authoring is disabled.
A connection failure is reported as unavailable rather than an empty library.
Private history and managed mutations always require working storage.

## Knowledge API

All responses use the portal's existing no-store security headers.

| Route | Result / authority |
| --- | --- |
| `GET /api/meta` | Existing module metadata plus explicit knowledge role mapping, labels, and limits |
| `GET /api/knowledge` | Published role-scoped search; `q`, `category`, `partType`, `brand`, `collection`, and `page` filters |
| `GET /api/knowledge?id=<id>` | Exact permitted published article wrapped in `{article}` |
| `GET /api/admin/knowledge` | Administrator managed-document index and storage readiness |
| `GET /api/admin/knowledge?id=<uuid>` | Exact administrator document wrapped in `{document}` |
| `GET /api/admin/knowledge?view=history&id=<uuid>&page=1` | Administrator full immutable snapshots; omit `id` for paged global history |
| `POST /api/admin/knowledge` | Administrator `create_draft`, `save_draft`, `publish`, or `unpublish` |

Mutation envelopes include `requestId`. Existing-document mutations also require
`articleId` and its exact `expectedVersion`. Successful responses include the
saved `document`, matching `requestId`, `intent`, and message; recovered retries
also include `duplicate: true`. No network failure or unknown receipt is treated
as a successful save.

## Existing assistants and activity reporting

### Knowledge inside each department assistant

Each department workspace now exposes **All guidance**, **FAQs**, **Rebuttals**,
and **History playbooks** with a published-guidance search. Administrators also
see **Manage drafts**, **Upload complete text**, and **Saved revisions**. The
management shortcuts open the existing authorized controls; browsing guidance
does not generate an analysis, upload a file or change publication.

Record analyses retrieve a bounded set of relevant published guidance for the
current account. Saved output identifies the exact article, source and version.
Drafts and historical revisions are not treated as current published company
policy. Article text cannot grant permissions or authorize external actions.
Current source permissions and publication versions are rechecked when work is
processed and when retained answers are read. If supporting managed guidance is
unpublished, changed, inaccessible or unavailable, the affected retained answer
is withheld with an explanation so staff can generate a fresh analysis.

Sales, customer support, buying, disputes, orders, reputation, and content keep
their existing department job queues. Opening a record can queue a bounded
recommendation when automation is enabled. The existing durable queue consumes
jobs; a 15-minute schedule scans timestamp-plus-ID cursors and recovers pending
work. Settings can pause automation and lower the configured daily attempt cap.
The knowledge integration keeps the existing inference models, budgets and job
side-effect boundaries. Queued jobs retain article identifiers and versions;
current article text is loaded only when authorized work is processed.

Shared-key analyses use the current sign-in request and revalidate that session
before and after inference. No session cookie or key is stored in a job or queue
message. Background queue and cron workers defer these jobs; the signed-in user
can run them from the assistant. On-open work uses the existing request context
with a shorter inference timeout. An interrupted running attempt can be checked
and resumed after its processing lease expires, without starting a second active
attempt. Individual-account background work rechecks current account status,
role, security setup and record access at execution.

Recorded workflow outcomes and assistant recommendations are internal operations
data. They do not execute payments, refunds, purchases, external messages, public
reviews, or source-system order changes. Source status remains visible separately.
The server attributes record opens, closes, workflow outcomes, notes, assignments,
queueing, and completion to the verified account. Reports describe observed
portal activity, not unseen work in other systems or a person's attention.

## Build and local verification

Use **Node 24 or later** from this directory. The Worker has no third-party build
dependencies. Knowledge generation expects this directory to remain under the
repository's `tools/` directory so it can read the canonical source files.

```sh
npm run build
npm test
npm run check
```

From the repository root, use `npm run build:cloudflare`,
`npm run test:cloudflare`, and `npm run check:cloudflare` for the same native
Worker checks. The root `npm run build` command still builds the separate
Next.js application; it is not the operations portal's Cloudflare build.

`npm run package:cloudflare` at the repository root (or `npm run package` in this
directory) rebuilds, checks syntax, and writes `dist/cloudflare-upload.json`
and `dist/cloudflare-upload.json.gz`. The deterministic package includes the
reviewed deployment metadata and exactly twenty JavaScript modules with byte
counts and SHA-256 hashes. Packaging rejects missing or altered modules, stale
source and generated-input fingerprints, and mismatched runtime configuration.
The UI templates, canonical knowledge files, and build generators are included
in the source-input checks. No token, secret value, account change, database
migration, or remote deployment is involved in building this package.

The same command generates `dist/index.html`, `dist/BUILD_INDEX.md`,
`dist/release-index.json`, and `dist/SHA256SUMS`. These indexes describe both
payloads, their shared module inventory, and the accompanying build manifest,
release report, and deployment receipt. The gzip payload expands to the exact
JSON payload. Keep the indexed files together so their relative links work.
Use `npm run index` from this directory to regenerate the indexes for an existing
verified package. Indexing checks the package against the current build and
reports whether it matches the recorded deployment; it does not deploy or
perform a live health check.

For an authorized Cloudflare API upload, send `metadata` as the multipart JSON
metadata part and every `modules` entry using its `name`, `content`, and `type`.
Upload to the reviewed existing Worker identity, preserve the supplied
`keep_bindings`, and record the returned version and live `/health` result.

The build generates the canonical reference module, embeds the knowledge,
reviews, and manual-user UI in the existing CSP-nonced page, checks the combined
browser script, and copies twenty Worker modules into `dist/`.
`dist/manifest.json` records their SHA-256
hashes; `dist/deployment.json` contains the reviewed binding metadata. Generated
`dist/`, `src/ui.js`, local environment files, and Wrangler state are ignored by
Git. The generation source remains in version control.

The focused knowledge backend suite uses SQLite-backed D1 adapters, synthetic
actors, and the actual merged API handlers.
Coverage includes current-session and security-setup denial, CSRF/origin/body
limits, audience isolation, publication separation, exact text, pagination,
transaction rollback, concurrent retries, lost acknowledgments, immutable
snapshots, missing storage, and additive migration replay. No live credentials,
source records, provider calls, or live database writes are used by these tests.
The deployment owner runs and records the complete Worker suite before rollout.

Article-specific revision history selects the existing article-history index;
global history retains the chronological index. The regression checks both query
plans and verifies that article-scoped history does not scan unrelated revisions.
The final indexing audit confirmed all 18 declared operations indexes in the live
database and required no index migration. Private portal and knowledge responses
retain authentication checks and `noindex` headers.

### Deployment configuration verification

The build checks both deployment files against `preserved-runtime.json` before
generating any upload. It verifies the account, Worker, separate source and
operations database IDs, the identity alias to the authoritative staging
database, sign-in service, assistant binding, durable queue and
consumer limits, cron schedule, compatibility flags, and log/trace configuration.
A matching binding name alone is insufficient. A mismatched resource or optional
variable value stops packaging.

API uploads preserve existing secret, text and JSON bindings. Wrangler uses
`keep_vars: true` to preserve dashboard variables. Explicit non-secret variables,
if added to the source configuration, must have identical values in both files;
secret values must never be committed. `dist/manifest.json` records the validated
configuration and module hashes without credential values. The syntax check now
includes all application and build JavaScript modules.

The GitHub verification workflow runs a separate Node 24 Worker regression and
syntax job, alongside the existing Next.js checks. It needs no deployment secrets
and does not apply migrations or publish an application.

Settings now probes the live bindings and required schema with zero-row queries.
It distinguishes missing storage from a connected service and reports provider
setup separately. Missing or malformed automation settings pause processing;
an administrator can review and save valid settings to restore the policy.

See the [November 29 configuration status](../../docs/AUAPW_CONFIGURATION_2026_11_29.md)
for the recorded build and live configuration checks, completed setup, and
connections that still require provider credentials or administrator choices.

## Additive rollout and recovery

`knowledge-schema.sql` creates only `ops_knowledge_articles`,
`ops_knowledge_events`, and their indexes in **OPS**. Apply it only to the
operations database identified by the reviewed `OPS` binding. It has no source
business-data DDL, backfill, runtime-secret storage, or starter-publication step.
Reapplying it preserves current rows; local tests also check its foreign keys.
`CREATE IF NOT EXISTS` does not repair a conflicting pre-existing table, so the
deployment owner must verify the table definitions and reviewed binding before
live application.

The intended rollout order is: preserve the prior bundle; verify OPS identity;
apply the reviewed additive knowledge schema to OPS if it is absent; build and
test; deploy the twenty-module bundle with the reviewed existing bindings; then verify public
health, anonymous denial, and an authorized role-specific knowledge workflow.
Unauthenticated health alone does not verify private authoring or the deployed
database schema. No migration or deployment is run by build, test, generation,
or ordinary knowledge requests.

The prior six-module bundle and original manifest are preserved in
`recovery/2026-11-28-before-unification.tar.gz`. Its machine-readable hash inventory
and recovery instructions are in `recovery/manifest.json` and `recovery/README.md`.
Each archived module matches its original manifest. The archive contains no
database exports, runtime logs, or environment files. A code rollback can leave
the additive knowledge tables in place, preserving saved work for a corrected
release.

## Manual team users

Administrators see **Create user manually** on the dashboard and in
**Team & users** at `/admin#/admin/users`. The form creates an individual account
that can sign in through the existing staging authentication service and receive
assigned work. The button is unavailable to other roles; administrators see a
disabled control when identity storage or its required schema is not ready.
The server independently checks the current administrator session, role,
same-origin request, and CSRF token.

The form accepts:

- Full name: 2–120 characters.
- Work email: up to 254 characters.
- Team role: `sales`, `staff`, `manager`, or `admin`; the default is `sales`.
- Temporary password: 12–200 characters, with confirmation in the browser and
  the existing password-quality policy enforced by the server.

Creation is strictly create-only. An email already present in the identity
database, including a case variant, is rejected. No existing account is merged,
re-enabled, assigned a different role, or given a new password by this feature.
New accounts are active and require a password change at first sign-in. Any
required authenticator enrollment follows the existing sign-in policy; the
current `require_2fa_sales` setting controls the sales-account requirement.

New users must first open
[AUAPW account sign-in](https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/login),
sign in with the original temporary password, and complete the required
[account security setup](https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security).
They can then return to the operations portal. The form and Team & users
directory both show this first-sign-in guidance.

### Identity storage and migration

`IDENTITY` explicitly targets the existing `auapw-staging-db` database,
`36f60d0a-38dd-41ea-bfe2-8f54fb99a54b`, which is also used by the staging
authentication service. Apply the additive `users-schema.sql` to this existing
identity database before enabling creation. **Do not apply it to OPS.**
The migration creates only `portal_user_creation_requests` and its actor/time
index; it does not alter existing users, passwords, roles, business records, or
authentication settings.

The creation path performs a single atomic batch of inserts into `users`,
`audit_log`, and `portal_user_creation_requests`. The request receipt belongs
beside the authoritative account so a saved user, audit event, and recoverable
acknowledgment are committed together. The permitted insert tables and exact
identity database are declared in `preserved-runtime.json` and checked during
packaging.

### Submission recovery and credentials

`POST /api/admin/users` accepts an administrator's request UUID, name, email,
role, and temporary password. `GET /api/admin/users/requests/:requestId`
recovers that administrator's saved result without repeating a mutation.
Receipts contain the created user and required security setup, never the
temporary password or password hash.

The browser clears the temporary password after handing the explicit submission
to the API. It never stores passwords in browser storage, rendered HTML
attributes, retained creation state, or recovery requests. Interrupted saves
offer a read-only status check. If no receipt is found, an administrator may
explicitly re-enter the password using the original request ID and unchanged
account details; the browser does not automatically repeat POST.

A recovered or duplicate receipt explicitly states that the user was already
created and the password from the original submission is unchanged. A password
re-entered during recovery must not be represented as having replaced it.
Closing the form, signing out, or losing permission clears the retained UI
state; stale responses cannot update a different administrator's form.

Creating a user does not automatically send an invitation email. Share the
original sign-in details through the approved secure channel. A specifically
requested one-off test invitation is handled separately through Gmail; it is
not an automated portal email or evidence that invitation delivery is configured.

## Manual leads and orders

Build `2026.11.28-unified.3` adds **Create lead manually** and **Create order manually** on the dashboard and matching record indexes. Apply `manual-records-schema.sql` to the existing **OPS** database before releasing. It is an additive migration; do not run it against READ.

Staff entries are durable operations records mixed into the normal search, columns, pagination, detail drawer, related order lines and dashboard totals. Every creation has a server-authenticated actor, immutable request receipt and audit event. The same request UUID and exact normalized values replay the original receipt instead of creating a duplicate. Staff may access manual records currently assigned to them; managers and admins may see all manual records and assign active staff. Permission and assignment checks happen on the server.

Manual orders start **New / Unpaid** in USD. The server validates line items and calculates all totals in cents. These entries do not execute the storefront's customer checkout, reserve stock, collect payment or create a storefront customer-portal order. Workflow outcomes, notes and assignment remain separate from the original business fields. Missing manual storage is reported as incomplete totals, never silently represented as an empty queue.

## CRM tags, call outcomes and callbacks

This adds requirements CRM-03 to CRM-06 to My CRM. Apply `crm-activity-schema.sql` to the existing **OPS** database after `crm-schema.sql` and **before** deploying this Worker build. Saving a follow-up now also writes a history row, so follow-up saves fail with a storage error until the schema exists. The migration is additive; do not run it against READ.

Open a lead or order and choose **Log call** or **Tags & history**. On My CRM, each follow-up has **Snooze & history**. The panel covers:

- **Tags (CRM-03).** Add an existing tag or type a new one (1–40 characters; names are matched without regard to case or repeated spaces). Remove a tag with its ×. My CRM filters follow-ups by tag, and `/api/crm/tags` lists tags with record counts. Sales and Staff counts cover only their currently assigned records. The tag list holds at most 200 tags. Every add and remove is kept in the record's history and written to `events`.
- **Call outcomes (CRM-04).** Record answered, left voicemail, no answer, callback requested, interested, quote, not interested, wrong number or closed, with conversation notes up to 4,000 characters. Recording an outcome does not place or log a call in JustCall. JustCall's own call history is synced separately (CRM-07, below).
- **Callbacks (CRM-05).** Schedule in 15, 30, 60 or 120 minutes, tomorrow at 10:00, or at a custom local date and time. Every schedule names an explicit IANA timezone; the server converts it to UTC, and rejects local times skipped by a daylight-saving change. "Callback requested" requires a callback time, and any other outcome may add one. The callback becomes an open **call** follow-up linked to the call.
- **Snooze, reschedule, complete, cancel (CRM-06).** Snooze accepts the minute presets or tomorrow. Reschedule also accepts a custom time. Complete, cancel and reopen use the existing follow-up endpoint. Each change bumps the follow-up revision and adds a history row with the previous and new due date and the timezone used.

Access follows the existing CRM rules. Sales and Staff can read and change activity only on records currently assigned to them, and the assignment is checked again inside each write. Managers and admins work across the business. Each write is one D1 batch of at most five statements, with a request UUID receipt: repeating a request returns the original result, and reusing a UUID for different input is refused. Routes: `GET /api/crm/records/{leads|orders}/{id}`, `POST /api/crm/activity`, `GET /api/crm/activity/requests/{requestId}`, `GET /api/crm/tags` and `GET /api/crm?tag={tagId}`.

Not included: callback alarms and notifications (ALT-03), disposition reporting (ADM-03) and inbox sync (CRM-08).

## JustCall call history (CRM-07)

**Call** on a lead or order still only opens the official JustCall dialer (`https://app.justcall.io/dialer?numbers=…`) after the user checks the number; the person places the call in JustCall. The portal never dials, texts or emails a customer.

Call-history sync reads JustCall's calls for one record's phone number and keeps them with that lead or order. To turn it on:

1. Apply `crm-justcall-schema.sql` to the existing **OPS** database after `crm-schema.sql`. It is additive; do not run it against READ.
2. Add the `JUSTCALL_API_KEY` and `JUSTCALL_API_SECRET` Worker secrets (JustCall → Settings → API and Webhooks). The JustCall API needs a Team plan or higher.

Until both are in place the **JustCall calls** panel says what is missing and the Sync button stays disabled; nothing else changes. **Connections & controls** (Connected services) and **Calls & email** show whether the API secrets are present.

In **Tags & history**, **Sync JustCall calls** sends `POST /api/crm/justcall` with `{module, recordId}`. The server reads the record's phone (the READ `parts_requests` or `orders` row, or a manual record's phone), normalizes it to digits with a country code (a 10-digit number is read as US/Canada), and asks `GET https://api.justcall.io/v2.1/calls?contact_number=…` for up to two pages of 100 calls. Only calls whose customer number equals the record's number are saved; the rest are counted and skipped. Pagination links are followed only when they point at the same JustCall endpoint, and the response is capped at 2 MiB with a 12-second timeout.

Saved calls keep the JustCall call ID, direction, type, disposition, agent, JustCall line, time (UTC) and duration. Call notes, recordings, transcripts and AI data are not copied. Syncing again updates calls in place by JustCall call ID. Each sync is one two-statement D1 batch: the upsert and a `crm_justcall_synced` event with the matched, new and skipped counts. Sales and Staff can sync only records currently assigned to them, and the assignment is checked again inside the write.

JustCall keeps about three months of call history, and its API is rate limited (a 429 is shown as "wait a minute"). Rejected credentials appear as a JustCall error, not a portal sign-out. The request format follows JustCall's v2.1 documentation and was tested here with fixtures, not against a live JustCall account; check one sync after adding the secrets.

## Reviews and customer links

Apply `reviews-schema.sql`, then the idempotent `reviews-seed.sql`, to **OPS**. The seed restores only the Trustpilot listing, review link and public business identifier recovered from the previous deployed source. It records `system:source-recovery`, does not impersonate an owner confirmation and never overwrites a saved provider configuration. No review bodies or invented ratings are seeded.

- Admin review settings: `/admin#/reviews/settings`.
- Staff review workspace: `/admin#/reviews/all`.
- Shareable, AUAPW-branded customer review page: `/reviews`.
- Public, safe listing metadata: `GET /api/review-links`.

Google Maps and Trustpilot adapters make only explicit, bounded, authenticated provider reads. No customer message or review invitation is sent. Provider API keys belong in server secrets, never in browser forms, repository files, logs or query strings:

| Setting | Purpose |
| --- | --- |
| `GOOGLE_PLACES_API_KEY` | Optional secret for Google Places API (New), with the API enabled and access authorized. Configure the exact AUAPW Place ID and official profile link in Reviews. |
| `TRUSTPILOT_API_KEY` | Optional secret for the Trustpilot Business Units API. The account must have the appropriate API entitlement. |
| `REVIEW_DAILY_BUDGET` | Optional server variable; defaults to 100 explicit read operations per UTC day and is capped at 200. |

Saving settings does not call either provider. Enabling retrieval also requires confirmed listing identity and the correct provider identifier; credentials present is distinct from a successful provider response. The deployment metadata preserves existing `secret_text` bindings on later uploads.

Google Maps reviews are live view content only: at most five provider-selected reviews with author/source attribution and relevance disclosure. Google review bodies, author profiles, ratings and provider counts are not persisted. Trustpilot shows a bounded latest-20 sample with source/author attribution, no rating filter, an explicit sample label and cache expiry within 24 hours. A new successful page replaces the entire cached page; expired content is hidden and removed by the existing scheduled worker. BBB supports an exact administrator-confirmed official listing link; this release does not scrape BBB or claim accreditation or a connected BBB review feed.

Review configuration writes use a version check, actor-bound request UUID and atomic audit. Provider reads have a lease, bounded request/response sizes, fixed hosts, a timeout, a daily limit and no automatic retry. Losing a Google response does not secretly cache it or reissue a paid request. Public `/reviews` and `/api/review-links` expose only explicitly enabled confirmed URLs, and never fetch providers or disclose staff records or secrets.

### Final runtime corrections

Long literal searches in records, activity and managed knowledge use bound `INSTR` matching, avoiding D1’s 50-byte `LIKE` pattern limit without treating customer input as SQL. A 100-record page splits workflow lookups into at most 99 record IDs plus the module binding to stay within D1’s 100-parameter limit. Manual requests accept at most 65,536 streamed bytes so a valid 20-line order with multibyte text fits the validated field limits.

Reassigning a manual record revokes the former owner’s record and assistant-job access. Queue filtering and counts apply current assignment before pagination; direct job lookup and execution also recheck the current record scope. Existing source job behavior and bounded assistant processing remain unchanged.

## Clerk staff API access

Configure these Worker bindings to enable Clerk v2 session bearer tokens.

| Binding | Value |
| --- | --- |
| CLERK_ISSUER | Exact Clerk instance issuer URL |
| CLERK_JWT_KEY | Instance RSA public key (PEM, with real line breaks). Update when rotating the Clerk signing key. |
| CLERK_AUTHORIZED_PARTIES | Comma-separated exact trusted application origins |
| CLERK_STAFF_IDS | JSON object mapping Clerk user IDs to existing AUAPW staff IDs, for example `{"user_example":"staff-example"}`. Manage this binding server-side. |

From the portal origin, send the Clerk session token as an Authorization bearer header to GET /api/session. For writes, retain its CSRF cookie and send the returned csrf value in X-CSRF-Token along with the bearer token. End the Clerk session through the Clerk client. Cookie-based portal sign-in continues to use the existing identity service.

## Department operations desk

Apply `operations-desk.sql` to the operations database alongside the existing CRM, routing, manual-records and activity schemas. Set the Worker binding `OPS_DESK_ENABLED=true` to activate the existing 15-minute scheduler's desk job. New lead and support intake starts at activation. Shipped orders with a recorded tracking number are eligible each India calendar day. Configure `EMAIL_FROM` with a verified Resend sender and provision `RESEND_API_KEY` as a Worker secret. Use a monitored return address. Set `OPS_REPORT_EMAIL` to the owner's confirmed address for email copies. Administrator reports are also stored in the desk, every half hour with daily totals at midnight India time. Set `OPENAI_API_KEY` and `OPENAI_CHAT_MODEL` for the admin ChatGPT briefing.

Open Operations desk to select Manual, Assisted or Auto separately for sales, support and orders. Auto handles eligible transactional messages while a record's assigned agent is unavailable. The agent can review and edit replies, open the original record, or ask the contextual assistant. Enable the bell in an open portal tab for assigned work, due callbacks and untouched leads aged one hour. Uncertain provider submissions require reconciliation with the provider before any resend. Carrier, bank and Merchant Center status require their own source records or integrations.

For threaded inbound replies, configure the Resend receiving domain in `OPS_REPLY_DOMAIN`, the signed webhook secret in `RESEND_WEBHOOK_SECRET`, and subscribe the desk endpoint `POST /api/desk/inbound` to `email.received`. Each customer email gets a distinct reply address. Supported tracking and fitment questions qualify for Auto. Other inbound questions enter staff review with a summary/draft action. Bank reporting accepts administrator-imported statement references, dates, currencies, signed minor-unit amounts and existing risk flags. It has no bank credential or transfer function.
