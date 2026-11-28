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
| `READ` | Existing staging business database | Parameterized business-record reads; knowledge never queries or writes this binding |
| `OPS` | Operations database | Workflow activity, assignments, assistant jobs, settings, and the two new knowledge tables |
| `AI` | Existing inference binding | Existing department-assistant configuration remains unchanged |
| `AI_QUEUE` | Existing durable work queue | Existing bounded assistant-job execution and retry behavior |

Every protected route checks the existing staging session. Required password or
two-factor setup blocks access. Mutations additionally require a same-origin
request and the existing CSRF cookie/header pair. Browser-supplied account IDs
or roles do not establish authority. Existing shared-key sessions retain their
shared identity; individual attribution requires an individual staging account.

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
reviewed deployment metadata and exactly twelve JavaScript modules with byte
counts and SHA-256 hashes. Packaging rejects missing or altered modules, stale
source and generated-input fingerprints, and mismatched runtime configuration.
The UI templates, canonical knowledge files, and build generators are included
in the source-input checks. No token, secret value, account change, database
migration, or remote deployment is involved in building this package.

For an authorized Cloudflare API upload, send `metadata` as the multipart JSON
metadata part and every `modules` entry using its `name`, `content`, and `type`.
Upload to the reviewed existing Worker identity, preserve the supplied
`keep_bindings`, and record the returned version and live `/health` result.

The build generates the canonical reference module, embeds the native knowledge
UI in the existing CSP-nonced page, checks the combined browser script, and copies
twelve Worker modules into `dist/`. `dist/manifest.json` records their SHA-256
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
operations database IDs, sign-in service, assistant binding, durable queue and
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
test; deploy the twelve-module bundle with the reviewed existing bindings; then verify public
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

## Manual leads and orders

Build `2026.11.28-unified.3` adds **Create lead manually** and **Create order manually** on the dashboard and matching record indexes. Apply `manual-records-schema.sql` to the existing **OPS** database before releasing. It is an additive migration; do not run it against READ.

Staff entries are durable operations records mixed into the normal search, columns, pagination, detail drawer, related order lines and dashboard totals. Every creation has a server-authenticated actor, immutable request receipt and audit event. The same request UUID and exact normalized values replay the original receipt instead of creating a duplicate. Staff may access manual records currently assigned to them; managers and admins may see all manual records and assign active staff. Permission and assignment checks happen on the server.

Manual orders start **New / Unpaid** in USD. The server validates line items and calculates all totals in cents. These entries do not execute the storefront's customer checkout, reserve stock, collect payment or create a storefront customer-portal order. Workflow outcomes, notes and assignment remain separate from the original business fields. Missing manual storage is reported as incomplete totals, never silently represented as an empty queue.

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
