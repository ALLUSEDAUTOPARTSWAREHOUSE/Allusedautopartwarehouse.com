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

Sales, customer support, buying, disputes, orders, reputation, and content keep
their existing department job queues. Opening a record can queue a bounded
recommendation when automation is enabled. The existing durable queue consumes
jobs; a 15-minute schedule scans timestamp-plus-ID cursors and recovers pending
work. Settings can pause automation and lower the configured daily attempt cap.
The knowledge merge does not change inference models, budgets, job side effects,
or retained job inputs.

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

The build generates the canonical reference module, embeds the native knowledge
UI in the existing CSP-nonced page, checks the combined browser script, and copies
eight Worker modules into `dist/`. `dist/manifest.json` records their SHA-256
hashes; `dist/deployment.json` contains the reviewed binding metadata. Generated
`dist/`, `src/ui.js`, local environment files, and Wrangler state are ignored by
Git. The generation source remains in version control.

The focused knowledge backend suite currently has **25 passing tests**. It uses
SQLite-backed D1 adapters, synthetic actors, and the actual merged API handlers.
Coverage includes current-session and security-setup denial, CSRF/origin/body
limits, audience isolation, publication separation, exact text, pagination,
transaction rollback, concurrent retries, lost acknowledgments, immutable
snapshots, missing storage, and additive migration replay. No live credentials,
source records, provider calls, or live database writes are used by these tests.
The deployment owner runs and records the complete Worker suite before rollout.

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
apply the reviewed additive knowledge schema to OPS; build and test; deploy the
eight-module bundle with the unchanged existing bindings; then verify public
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
