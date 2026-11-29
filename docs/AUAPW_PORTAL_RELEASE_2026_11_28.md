# AUAPW portal release — November 28, 2026

## Release outcome

The existing AUAPW Cloudflare operations Worker now includes the native knowledge
workspace, durable manual lead/order entry, review connections and the updated company design inside the same portal. The deployed
build is **`2026.11.28-unified.3`**. Existing staging sign-in, source-record access,
operations storage, assistant queue, and scheduled processing remain connected.

Live portal: <https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/dashboard>

Customer review page: <https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/reviews>

Live health endpoint: <https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/health>

This release merges the knowledge experience into the native Worker portal. It
does not establish a shared identity or a synchronized database between the
Worker application and the separate Next.js/PostgreSQL application. The private
review Site uses synthetic fixtures and is a separate review surface.

## Deployment evidence

| Item | Verified value |
| --- | --- |
| Worker | `auapw-admin-preview` |
| Build | `2026.11.28-unified.3` |
| Deployment time | `2026-11-28T16:38:13.484059Z` (22:08 IST) |
| Worker version | `ec6b8f5b-58b5-4918-a561-17303a8dd78a` |
| Deployment ID | `3a615006-d0c8-4703-8db9-0bfc3ceb7cbe` |
| Traffic allocation | 100% to this deployment |
| Health result | Deployed build reported with 127 knowledge articles |
| Existing bindings | Preserved after deployment |
| Queue consumer and settings | Preserved after deployment |
| Scheduled trigger | Existing `*/15 * * * *` schedule preserved |

The initial unification rollout applied the reviewed additive knowledge migration to the operations
D1 database only. All **six statements succeeded**. Immediately after migration,
the managed knowledge article and revision counts were both **zero**. The rollout
did not seed live customer records or publish managed articles. The 127 built-in
references are packaged source-controlled guidance, separate from managed storage.

The migration creates `ops_knowledge_articles`, `ops_knowledge_events`, and their
indexes. It does not alter the staging commerce database. The Worker build and
ordinary knowledge requests do not run migrations.

## Company design verification

The live sign-in screen was inspected in a browser after deployment. The review
confirmed the supplied silver AUAPW logo, the steel/cyan visual treatment, the
carbon background, and working pause/resume controls for its motion.

The supplied logo was preserved unchanged. Its SHA-256 is:

```text
3420faf9033efcee358f7b753665c6b47a0fd98cc10ee75e094a1b0427c8c3da
```

The private review browser also verified exact FAQ opening, copying into a private draft, saving complete text, and opening its immutable saved revision. Those actions used browser-local synthetic fixtures.

The live browser check verifies the deployed sign-in surface and its controls. It does
not claim that a real administrator's authenticated session or every private
business-record flow was exercised in the live browser.

## Final manual-entry and reviews rollout

The follow-up release applied **12 successful additive statements** to OPS: manual records and indexes, review configuration/history/read/cache tables, and the idempotent recovered Trustpilot link. Verification returned zero manually entered customer records, one recovered review connection, one recovery audit and zero cached review feeds. No customer fixture or rating was seeded. READ was not mutated.

**Create lead manually** and **Create order manually** are available on the dashboard and their respective indexes. Saved entries appear in the ordinary queues, search, columns and record drawers, with exact entered lines, staff ownership, immutable creation receipts and audit events. Limited staff see assigned manual records; managers/admins can assign active staff. Orders start New/Unpaid, and totals are computed in integer cents. These are operations records; storefront checkout, stock reservation, payment collection and customer-portal order creation are separate integrations.

Final review fixed current-assignment access for retained assistant outputs, long literal search and Unicode query failures, D1 parameter limits on 100-row pages, multibyte order request sizes, malformed save receipts, initial review-history versions, CSP style nonces, zero-review provider results, late configuration/read races and stale review display after expiry.

Reviews has separate All, Google Maps, Trustpilot, BBB and Connections & links views. The public branded `/reviews` page exposes confirmed, enabled official customer links only. The existing Trustpilot listing, review link and public business identifier were recovered from the previous deployed source and checked against its official page. The seed records Existing source recovery, leaves API retrieval disabled and does not overwrite later settings.

| Channel | Deployed state | Remaining setup |
| --- | --- | --- |
| Trustpilot customer links | Restored and verified on live `/reviews` | None for the existing review/profile links |
| Trustpilot review feed | Adapter and UI deployed; no provider read made | Authorized server API key and eligible API access; enable and check connection |
| Google Maps | Adapter, configuration, attribution and live-only display deployed | Exact business Place ID/listing and authorized server API key |
| BBB | Official-link configuration deployed | Confirm which company profile to publish; automated review retrieval is not implemented |

The final browser checks verified the live health build, safe public review-link JSON, rendered customer review page, exact supplied logo and existing admin sign-in. The manual forms, $2,530.41 order calculation, review settings and recovery history were also checked in a local browser using explicit synthetic fixtures. No live administrator credentials, provider API requests, real customer creates or external messages were used in verification.

Details: [manual/reviews deployment receipt](../tools/auapw-operations-worker/release-20261128-manual-reviews.json) and [review configuration runbook](../tools/auapw-operations-worker/REVIEWS.md). The prior unification receipt is retained separately in `release-20261128.json` for rollback evidence.

## Native knowledge workspace

The portal contains **127 built-in articles across 16 categories**, including
**59 FAQs**, **33 rebuttals**, and **17 history playbooks**. The collections provide
operational guidance; they do not represent verified customer histories,
inventory quantities, promised warranties, or completed transactions.

The native workspace provides published search and exact article reads,
administrator-only private drafts, explicit publish/unpublish controls,
complete-text upload, and full saved revision history. Article links use the
Worker's own route, `/admin/#/knowledge/all?id=<id>`, so an exact article opens
inside the portal.

Uploads accept UTF-8 text, Markdown, CSV, and JSON up to 1 MiB. They preserve the
complete original text in at most 128 ordered sections of at most 12,000 UTF-16
text units. The client verifies each exact saved receipt and the combined
original SHA-256. An individual edited article can contain up to 24,000 text
units. Upload saves private drafts; publication remains an explicit separate
administrator action.

Drafts and published content are stored separately. Writes require the exact
current version and a stable request UUID. A conditional article change and its
audit receipt commit in one D1 batch. Stale versions, conflicting receipts, and
audit failures roll back; an uncertain acknowledgment can be recovered with the
same actor and exact request. History retains the full saved document, actor,
action, timestamp, and before/after versions.

| Existing Worker account role | Knowledge access |
| --- | --- |
| `sales` | Published articles for `sales_agent` |
| `staff` | Published articles for `support_team` |
| `manager` | All published departments |
| `admin` | All published departments, drafts, upload, publishing, and revision history |

Buying-only and finance-only managed guidance is not granted to generic staff.
Existing staging authentication remains authoritative, including required
password and two-factor setup. The API checks the current account before private
access; mutations additionally require same-origin requests and the existing
CSRF protection. Knowledge access denial clears retained private browser state,
including drafts, upload receipts, and history, and guards against late responses
from a previous signed-in identity.

## Application and data boundaries

| Surface | Identity and data | Release boundary |
| --- | --- | --- |
| Live native Worker portal | Existing staging Worker authentication; source business reads through `READ`; workflow and knowledge persistence through `OPS` | Knowledge, company design, manual lead/order entry and reviews are deployed here. Workflow outcomes remain distinct from source-system status. |
| Next.js application in PR310 | Its existing owner/staff identity and PostgreSQL services | Source changes are tested but PR310 remains open and unmerged. Its separate Vercel deployment blocker was not changed by this rollout. |
| Private review Site | Explicitly synthetic records and in-memory fixture behavior | A design and workflow review surface, not a live customer-data or administrator-authentication bridge. |

The Worker continues to expose its thirteen permitted record workspaces through
fixed metadata and parameterized source queries. Knowledge operations use only
`OPS`; they do not query or mutate the source `READ` database. Internal notes,
assignments, recorded workflow outcomes, and knowledge publication do not execute
payments, refunds, purchases, external messages, or source-order status changes.

The existing assistant inference configuration, job side effects, durable queue,
and 15-minute schedule were preserved. The knowledge merge does not inject
restricted knowledge into retained asynchronous job snapshots. No external
messages were sent and no provider inference calls were made during this release
verification.

## Local verification results

| Gate | Result |
| --- | --- |
| Worker regression suite | **194/194 passed** |
| Final Worker syntax/build checks | Passed; 12 modules, 858,664 bytes |
| Final Worker ESLint | **0 errors; 0 warnings** |
| Next.js regression suite | **737/737 passed** |
| Next.js type checking | Passed |
| Eve plus Next.js production build | Passed |
| Initial repository ESLint | **0 errors; 32 warnings**; the added Worker warning was subsequently fixed and final Worker lint is clean |
| Production runtime smoke | **66/66 passed** against the locally built production server; anonymous requests, no model requests |

The tests include authentication and required-security denial, role boundaries,
CSRF and request-size enforcement, exact-text preservation, published/draft
separation, pagination, transaction rollback, concurrent retries, uncertain
acknowledgments, audit snapshots, additive migration replay, and source-read-only
boundaries. Test fixtures are synthetic. Local test success is separate from
verification of authenticated live workflows.

## Preserved prior bundle

The prior six-module Worker bundle and its original manifest are preserved in:

- [Prior bundle archive](../tools/auapw-operations-worker/recovery/2026-11-28-before-unification.tar.gz)
- [Recovery hash manifest](../tools/auapw-operations-worker/recovery/manifest.json)
- [Recovery instructions](../tools/auapw-operations-worker/recovery/README.md)

| Recovery property | Evidence |
| --- | --- |
| Original build | `2026.11.28-operations.1` |
| Archive size | 58,346 bytes |
| Members | Six exact JavaScript modules plus their original manifest |
| Module verification | Every module matched the original build manifest before archiving |
| Archive verification | Every archived member was read back and its SHA-256 verified |
| Targeted credential-literal scan | No matches in the included files |

Archive SHA-256:

```text
fd55ebd302e20fe7ca2f4ac4f9d09c12cb01c77a8298b6a9619a3888ca619c35
```

The archive contains no environment files, database exports, runtime logs, or
knowledge uploads. A code rollback can preserve the additive knowledge tables,
retaining saved work for a later corrected release. Actual rollback remains a
separate reviewed deployment action.

## Publication records and remaining limits

- **Production smoke:** 66/66 anonymous checks passed against the local production build. The smoke server shut down normally.
- **Private review Site:** publication succeeded at `2026-11-28T16:10:33.769873Z`. Owner-only access was preserved. URL: <https://auapw-crm-review-20261128.auapw-1602.chatgpt.site>. Source commit: `4d1e3d42d3404719110d77d982e87644bd239738`; deployment: `appgdep_6b0afce507608191a3ccc42e0d8f6189`. The published review passed 122 fixture and navigation checks and its static build. Records remain synthetic; edits reset on reload.
- **PR310:** open and unmerged at the time of this record. The live Worker update
  does not mean the Next.js pull request has merged.
- **Next.js/Vercel:** the previously observed account/billing deployment block
  remains a known separate hosting blocker. Payment, billing, access-control,
  and hosting-account settings were not changed to bypass it.
- **Live private workflows:** no administrator password or access key was
  retrieved for verification. Live sign-in design and public health were checked;
  a real end-user authenticated browser walkthrough is not claimed.

Implementation and operating details are documented in the
[Worker README](../tools/auapw-operations-worker/README.md). The deployment records above preserve the identity, data, and execution boundaries of each application.
