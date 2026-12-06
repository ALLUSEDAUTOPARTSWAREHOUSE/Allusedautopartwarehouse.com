# AUAPW final review, configuration audit and knowledge assistant release

## Deployed result

**The operations portal is deployed with build `2026.11.28-unified.5`.** The final rollout completed on **November 28, 2026 at 11:36:30 PM IST** (`2026-11-28T18:06:30.584359Z`).

- [Admin dashboard](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/dashboard)
- [Sales assistant and knowledge controls](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/departments/sales)
- [Knowledge FAQs](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/knowledge/faq)
- [Review connection settings](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/reviews/settings)
- [Public customer reviews page](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/reviews)
- [Implementation PR #310](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/pull/310)

The deployed application source is commit [`19ce3fc50a8d87622cc6bd09fbbd90c2d7294afe`](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/commit/19ce3fc50a8d87622cc6bd09fbbd90c2d7294afe), tree `8551cbbe41244fba9ff763af75a3c152d72ffa68`. The published tree was checked against the built source. All twelve module hashes were verified before upload.

Cloudflare deployment: `1455ddbf-018b-4210-92e5-4d6af3da4a01`. Version: `3e994cd3-5459-4765-8bec-52f2dd4eccd4`, serving 100% of traffic. The immediately previous version is `a1300986-6149-4263-a1c8-cf2bb2a48b5d`. The final documentation commit may follow the application commit; it does not change deployed code.

## Requested knowledge controls are in the assistant

The seven department assistant workspaces now contain AUAPW knowledge search and these requested controls:

| Control | Deployed Worker behavior | Access |
| --- | --- | --- |
| All guidance | Search the currently permitted published collection and open the exact article. | Signed-in users, subject to article audience. |
| FAQs | Filter the published collection to FAQs. | Signed-in users, subject to article audience. |
| Rebuttals | Filter the published collection to rebuttals. | Signed-in users, subject to article audience. |
| History playbooks | Open published operational playbooks; this is guidance, not a customer activity archive. | Signed-in users, subject to article audience. |
| Manage drafts | Open the existing knowledge draft workspace. | Administrators. |
| Upload complete text | Open the existing complete-text upload control. | Administrators. |
| Saved revisions | Open retained article revision history. | Administrators. |

The assistant supports refresh, published-guidance search, full-collection navigation and exact article navigation. Management controls retain existing role checks. Uploading or saving a draft does not silently publish it.

The built-in collection contains 127 articles across 16 categories. Record analyses select up to four relevant, permitted published references, each with a bounded excerpt. Saved answers identify the exact article, source label and publication version, and distinguish references actually cited by the model from other supplied references. A bounded reference selection does not claim that the entire library was read.

Queued jobs store article IDs and versions rather than article text. Execution reloads current publication text and checks the requesting account, role, security setup and record assignment before and after inference. The final save also checks managed-publication state and manual-record assignment. Changed, withdrawn or inaccessible supporting guidance causes affected retained answers to be withheld until a fresh analysis can be generated.

Article text is treated as reference material and cannot grant permissions or authorize external actions. Drafts and saved historical revisions are excluded from the Worker model context, including for administrators. The administrative shortcuts make those workspaces available for explicit review.

### Separate Next.js chatbot implementation

The separate Next.js application also now contains all seven administrator shortcuts, four published-collection shortcuts for staff, and source-evidence cards. Its assistant tools can search and read exact published articles. Administrator-only tools can list managed drafts, read a selected draft and inspect exact saved revisions, with current authorization checked at each call. These tools label private and historical text and do not upload, edit, publish or restore through chat.

Those Next.js changes passed local tests and the production build, but **they are not claimed as live on Vercel**. The Vercel account restriction described below still blocks deployment.

## Errors corrected in the final review

### Access and saved work

- Reassigning a manual record now revokes the former assignee's access to its history and reports as well as its record drawer and assistant jobs.
- Workflow assignment and outcome writes use version checks and atomic audit persistence. Concurrent changes return a conflict rather than overwriting a newer change.
- Invalid role keys and inactive accounts cannot gain access through object-property fallbacks.
- Browser requests are bound to the current sign-in generation. A late response from an old session cannot restore private state or overwrite a new session's CSRF value.
- Assistant execution rechecks individual-account activity, role and required password or sales two-factor setup.
- Saved job source checks batch article lookups within the database's parameter budget. The regression with 100 jobs and 400 different managed references uses five lookups, each with at most 92 parameters.

### Existing shared admin-key sign-in

Shared-key analyses continue to work with the existing sign-in method. Create and exact-job Run requests revalidate the initiating session through the existing authentication service before and after inference. No cookie, access key or verification callback is stored in a job or queue message.

Ordinary background queues and scheduled work defer jobs that require a live shared session. On-open processing uses its initiating request context with a 20-second inference deadline; explicit create/run retains the existing 90-second inference deadline. This leaves cleanup time within Cloudflare's documented 30-second HTTP background window, without promising that every network/database call will always finish in that window. [Cloudflare context documentation](https://developers.cloudflare.com/workers/runtime-apis/context/)

Expired or mismatched shared sessions leave work queued with a clear sign-in requirement, and no answer is accepted after a failed session check. Interrupted running jobs have a Check and resume action; the processing lease prevents duplicate execution.

### Recovery and application configuration

The separate Next.js account-recovery flow now limits repeated OTP requests, serializes verification attempts, enforces the verification-attempt limit and consumes the code atomically with password/session changes. A failed database transaction preserves recoverability. A failed email request cleans up only its own exact request.

Account email flows share a validated sender configuration. Malformed invitation cookies are rejected, raw provider errors are suppressed, and public telemetry is excluded from private account/sign-in paths.

The Worker configuration build now checks resource IDs and types, database separation, authentication service, queue consumer settings, schedule, observability, compatibility settings and optional-variable parity. API deployment preserves existing secret/text/JSON bindings, and Wrangler preserves dashboard variables. Missing or malformed automation settings pause processing; saving a reviewed valid policy can restore a missing row.

Settings uses current binding and zero-row schema diagnostics. A historical successful check or a present binding is not presented as proof of current provider delivery or inference.

## Validation completed

| Verification | Result |
| --- | --- |
| Worker regression tests | **249 / 249 passed** |
| Next.js regression tests | **759 / 759 passed** |
| Next.js type checking | Passed |
| Eve and Next.js production build | Passed |
| Local production runtime checks | **66 / 66 passed** |
| Worker production packaging | **12 modules, 896,163 bytes** |
| Worker syntax verification | **18 application/build modules passed** |
| Worker source/test lint | **0 errors, 0 warnings** |
| Whole-repository lint | **0 errors, 31 existing warnings** |
| Git whitespace/conflict checks | Passed |
| Live health | HTTP 200, exact final build and assistant knowledge capability |
| Live admin and public reviews pages | HTTP 200, CSP present |
| Live delivered knowledge controls | All seven requested labels present |
| Public review links | HTTP 200, storage ready, confirmed Trustpilot links |
| Anonymous metadata, knowledge and assistant jobs | HTTP 401 |

Controlled fixtures exercised role isolation, article access, source version changes, citation rejection, concurrent writes, shared-session expiry and recovery, and late model responses after timeout.

Live zero-row schema checks verified 11 source business tables and 14 operations tables. Final rollout checks also verified individual-account security columns and the source two-factor settings table. These checks returned no customer rows and wrote no data. No migration was required for this final release.

Post-deployment inspection confirmed the five existing bindings, queue producer/consumer, 15-minute schedule, logs and traces. Existing automatic processing limits remain five jobs per run and 200 attempts per day.

The public health flag `aiConfigured` confirms the binding, not a fresh model call. No authenticated live customer record mutation, customer message, payment, invitation, provider review read or model inference was performed as a test. Live signed-in assistant generation remains an end-to-end check for an authorized operator. Local model/provider fixtures and signed-out production checks do not establish live delivery.

No GitHub Actions run was observed for the exact application commit at the final status check; the regression/build results above are local results. A dedicated Node 24 Worker verification job has been added to the repository workflow.

## Remaining external configuration

| Area | Observed state | Required next step |
| --- | --- | --- |
| Vercel application | Three project checks on the exact application commit report **Account is blocked.** The aggregate check says No required projects to validate. | The account owner must resolve the Vercel restriction, then deploy and verify the application. |
| Google reviews | Code/settings deployed; listing and API secret unconfigured. | Confirm the exact company Place ID/listing and configure an authorized `GOOGLE_PLACES_API_KEY`. |
| Trustpilot | Confirmed listing and write-review links are live; retrieval disabled. | Configure authorized `TRUSTPILOT_API_KEY` access and verify the saved business-unit identity before enabling retrieval. |
| BBB | Official-link configuration available; no profile selected. | Choose the intended company profile. Two distinct official profiles were found; neither was silently selected. |
| Mail, invitations, JustCall, tracking and marketing | Source integrations exist; live delivery/access is unverified. | Verify intended provider accounts, required server configuration and explicitly authorized end-to-end delivery. |
| Storefront accounts and commerce | Separate Next.js application/database; Vercel deployment blocked. | Deploy that application and verify its account, payment and order connections. |

The current Worker secret-name list is empty, confirming that the Google and Trustpilot API keys are absent from this Worker. The Vercel environment metadata response was truncated upstream; only observed names are confirmed, and unobservable names are not classified as absent.

Manual orders remain New / Unpaid internal operations records. This release does not connect them to payment collection, stock reservation or storefront account orders. Existing source-commerce fields retain their established read-only boundary in the Worker portal.

The full field-by-field configuration guide is [AUAPW_CONFIGURATION_STATUS_2026_11_28.md](AUAPW_CONFIGURATION_STATUS_2026_11_28.md). The final deployment receipt is [release-20261128-knowledge-chatbot.json](../tools/auapw-operations-worker/release-20261128-knowledge-chatbot.json).

PR #310 remains open, unmerged and separate from PR #309. No production domain transfer, billing change or attempt to bypass Vercel's account restriction was made.

