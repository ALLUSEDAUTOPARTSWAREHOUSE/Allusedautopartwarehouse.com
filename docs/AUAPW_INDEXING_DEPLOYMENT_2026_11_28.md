# AUAPW indexing, configuration and deployment finalization

Finalized **November 29, 2026, IST** (November 28 UTC). The filename uses the UTC
audit date. This report supersedes the deployment status in the preceding v5
review; historical release reports remain unchanged.

## Release outcome

**The operations portal is live on build `2026.11.28-unified.6`. The separate
Next.js storefront is built and published in source, but Vercel rejected its
deployment because the existing AUAPW account is suspended.**

| Component | Confirmed result |
| --- | --- |
| Cloudflare operations portal | Deployed November 28, 2026 at **11:50:28 PM IST**, with 100% of traffic on v6. |
| Operations database indexes | All **18 declared secondary indexes** exist. Article history now uses its scoped index. No migration was required. |
| Department chatbot knowledge | All seven requested knowledge controls remain included in the deployed portal, with existing role and publication checks. |
| Next.js public indexing, catalog chat and anonymous sign-in corrections | Verified source published at **`136cc30637711cf922265ddec4d783b1b99f9bd8`**. Tests, production build and local runtime checks pass. |
| Vercel production deployment | Final source rejected with **HTTP 402 / `resource_creation_blocked`**. No deployment was created. |
| Public website availability | Live homepage, robots and sitemap probes returned **HTTP 402 / `DEPLOYMENT_DISABLED`**. |

### Open the deployed portal

- [AUAPW admin dashboard](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/dashboard)
- [Sales assistant and knowledge controls](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/departments/sales)
- [Knowledge FAQs](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/knowledge/faq)
- [Review connection settings](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/reviews/settings)
- [PR #310](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/pull/310)

Use the existing admin sign-in. PR #310 remains open, unmerged and separate from
PR #309. No account transfer or domain change was made.

## Internal knowledge and database indexing

The department assistants retain **All guidance, FAQs, Rebuttals, History
playbooks, Manage drafts, Upload complete text, and Saved revisions**. Refresh,
search and exact article/source navigation are included. Draft management,
uploads and saved revisions retain administrator permissions. A draft upload
does not publish the article automatically.

The deployed built-in collection contains **127 articles across 16 categories**.
Worker assistant answers use relevant, permitted published guidance with source
and version references. Drafts and historical revisions are available through
administrator controls, but are excluded from Worker model context. Reassignment,
changed publication and withdrawn guidance continue to invalidate access or stale
answers. The separate Next.js implementation also includes administrator-only
read tools for drafts and revisions; that application is still awaiting deployment.

The article-history query previously used an optional-filter expression that
could scan the global time index. It now adds a direct article predicate only
for scoped history. Query-plan verification shows:

```text
SEARCH ops_knowledge_events USING INDEX ops_knowledge_article_history (article_id=?)
```

Global history retains the chronological index, without a temporary sort. The
live audit confirmed all 18 declared operations indexes. These checks wrote no
rows and required no database migration. Existing queue settings, database
bindings, authentication service, 15-minute schedule, logs, traces and automation
limits were preserved and checked after deployment.

## Public website indexing corrections

These corrections are in the verified Next.js source and local production build;
they are not yet served by Vercel.

Brand sitemaps now read the current published manual-product database and saved
overrides directly. Publication/reset policy and hidden-product exclusions apply
before the page limit. This removes dependency on an unrefreshed process-wide
catalog overlay. Archived Acura product URLs were removed from the root sitemap.

Robots.txt advertises all 52 brand sitemap routes; the root sitemap includes
their public catalog pages and the published `/parts-guides` index. Product
pages are bounded to 10,000 rows per
sitemap page, with a sitemap index for larger brand collections. Query results
carry the count and page rows from one database snapshot. XML escaping, page
parameters, URL length and response-size limits are checked. Product modification
dates come from saved product timestamps; static pages no longer claim a new
modification time on every request.

The guide index links to published guides; this release does not claim that each
guide detail page is individually enumerated in a sitemap. A database failure
returns an uncached 503 with `Retry-After`, rather than a successful empty product
sitemap. Live inventory totals were not inferred from the local environment.

The canonical storefront remains `https://www.allusedautopartswarehouse.com`.
Private admin, staff, customer, account, sign-in and related page families carry
`noindex, nofollow, noarchive`; pages served on the admin hostname also carry the
private indexing policy. Anonymous private pages remain crawlable so a crawler can
read their noindex directive, while authentication protects the actual data.
Private API and agent paths remain blocked in robots, with the intended public
product-image exception. Google documents that a robots disallow can prevent
discovery of a page's noindex directive:
[Google noindex guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing).

The Worker preview continues to send noindex headers. Its Cloudflare-managed
robots response contains comments rather than crawl directives. No private
knowledge was added to a public sitemap. No search-engine submission was made,
and configuration or sitemap availability does not establish search inclusion.

## Public parts chatbot and sign-in corrections

The public parts chatbot previously used archived popularity records and could
label a priced item as in stock without current stock evidence. It now reads
current published product facts and applies publication/reset/hide rules to every
query. Search results, current browse parts and brand counts have explicit bounds.

Saved titles, prices and stock overrides are respected. Zero quantity and explicit
out-of-stock states take precedence, while backorder and preorder states are
retained. Missing price or stock evidence is shown as a request to call for price
or availability. Database failure returns a clear uncached 503; the interface
hides retained cards after failed refresh and offers retry and quote actions.
The quote action preserves the generic category for parts that are neither
engines nor transmissions.

Anonymous `/sign-in` and `/sign-up` pages now check for a BetterAuth session token
before importing the database-backed authentication module. Visitors without a
token can see the form or invitation requirement without initializing the
database. Plain and secure session-token cookies still trigger the original
full verification with the original request headers. Cookie presence never
grants access. Invalid or expired tokens, verification failures, safe redirects
and the server-side invitation requirement retain their established behavior.
An independent review found no authentication weakening in this change.

## Verification evidence

| Check | Final result |
| --- | --- |
| Native Worker regression tests | **251 / 251 passed** |
| Next.js regression tests | **788 / 788 passed** |
| Local production runtime checks | **79 / 79 passed** |
| Eve runtime and Next.js production build | Passed |
| Type checking | Passed; final production build also completed its TypeScript check |
| Worker syntax checks | 18 application/build modules passed |
| Worker packaging | 12 modules, 896,176 bytes |
| Worker and changed-file lint | 0 errors, 0 warnings |
| Whole-repository lint | 0 errors, 31 existing warnings |
| Final whitespace check | Passed |
| Local test-server cleanup | Confirmed stopped |
| Live v6 health, admin and review-link checks | Passed; exact build confirmed |
| Live anonymous knowledge/history access | HTTP 401 |
| Live operations-index audit | 18 / 18 declared indexes present |
| Post-deployment Worker configuration | Preserved and verified |

The local production probes cover canonical URLs, robots/sitemap behavior,
admin-host routing, private-page noindex, anonymous API denials, anonymous sign-in
pages and honest catalog-unavailable behavior. Native HTTP is used for hostname
probes because the fetch client did not preserve the requested Host header.

The credential-free build completes but emits BetterAuth missing-secret
diagnostics. The local runtime harness supplies a fresh random secret and
loopback auth origin only to the child server when local settings are missing.
It never prints or persists the secret. The report explicitly records those
fixtures and `liveSignInOrAccountsVerified: false`. No database or provider
credentials were invented. A local catalog-unavailable probe is not a test of
live product contents.

The test totals are local results; they are not presented as successful hosted
GitHub Actions or Vercel runs. No real customer account, order, invitation,
payment, message, review-provider request or model call was created as a test.
Live authenticated workflows and provider delivery remain separate checks.

## Deployment identity and receipt

| Field | Value |
| --- | --- |
| Worker build | `2026.11.28-unified.6` |
| Worker published source | `41bf8922a7847ca3449204cbe589ff9371c240cc` |
| Worker source tree | `892eefef397e95f4ba48c2a45ab0deb685481c8b` |
| Worker deployment | `a4d4301f-8c6b-4c78-9397-67ec78f3417e` |
| Worker version | `a6561113-3a67-453c-a4cb-d6253c3c27d9` |
| Traffic | 100% |
| Deployed UTC | `2026-11-28T18:20:28.846186Z` |
| Final Next.js source | `136cc30637711cf922265ddec4d783b1b99f9bd8` |
| Final Next.js source tree | `e8782cd7260d2f0bb414265c8e68769d46cdcdce` |

The published source trees were compared with the locally verified code. The
final documentation commit follows the application commit and changes no runtime
source. The machine-readable
[deployment receipt](../tools/auapw-operations-worker/release-20261128-index-configuration.json)
includes the live Worker checks, all 79 local runtime probes, index audit,
preserved configuration and final Vercel rejection.

## Required owner action and remaining connections

The final production deployment attempt targeted the existing
`allusedautopartswarehouse.com` project in the `teamauapw` Vercel team, using the
exact verified source above. Vercel returned HTTP 402, `resource_creation_blocked`,
and stated that the account is suspended and must be reactivated with a valid
payment method. No deployment was created. No authenticated Vercel CLI fallback
is available in this workspace. This is a hosting-account requirement, not a
compiler failure or an automatic approval-review rejection.

All three Vercel project checks on the final application commit also report
"Account is blocked." The aggregate check reports "No required projects to
validate"; that aggregate result does not establish a successful deployment.

The account owner must open the [AUAPW Vercel team](https://vercel.com/teamauapw),
open **Settings → Billing**, add or update a valid payment method and reactivate
the subscription. Then retry the final verified source deployment and check the
live homepage, canonical URLs, robots file, product sitemaps and authenticated
account workflows. The public homepage, robots file and sitemap currently return
HTTP 402 with `x-vercel-error: DEPLOYMENT_DISABLED`, so the restriction also
affects the existing public site. Billing was not modified during this task.

Google reviews still needs the exact authorized Place ID/listing and API key.
Trustpilot's confirmed listing and write-review links are live; its review feed
still needs authorized API access and remains disabled. BBB needs selection of
the intended company profile. The Worker's empty secret-name list confirms that
Google and Trustpilot API keys are absent from this Worker. Vercel environment
metadata was truncated upstream, so unobserved Next.js settings are not classified
as missing.

Mail, staff invitations, JustCall, tracking notifications, marketing and payment
connections require their intended provider configuration and authorized delivery
checks. Manual orders remain internal New / Unpaid operations records; this
release does not connect them to stock reservation or storefront account orders.
The field-by-field completion guide is
[AUAPW_CONFIGURATION_STATUS_2026_11_28.md](AUAPW_CONFIGURATION_STATUS_2026_11_28.md).
