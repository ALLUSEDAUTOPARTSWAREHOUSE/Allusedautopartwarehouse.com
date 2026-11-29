# AUAPW build and configuration status — November 29, 2026

## Result

The native Cloudflare portal was rebuilt as **2026.11.29-cloudflare.3**. Both upload files exactly match the recorded package for the active Cloudflare version. Live platform configuration was checked on **November 29, 2026, at 2:09–2:11 AM IST**; schema verification completed at **2:11:44 AM IST**. No platform configuration drift or missing operations schema was found.

Open the [AUAPW operations portal](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/dashboard). The active deployment routes 100% of traffic to version `a7c54f4e-7289-4240-b6c3-293f562d5a63`. The runtime package is unchanged, so this check did not perform another deployment. Vercel was not used.

The [machine-readable configuration record](../tools/auapw-operations-worker/configuration-20261129-verified.json) contains the checked settings, package hashes, deployment identifiers, test counts and remaining requirements.

## Configuration verified

| Area | Verified state |
| --- | --- |
| Operations database | All **33 required tables and 32 declared indexes** match the schema from the ten operations migration files. |
| Manual team users | All four identity-schema readiness probes passed against the authoritative account database. |
| Runtime resources | AI, AI_QUEUE, OPS, READ, IDENTITY and STAGING bindings match the reviewed resource identities. |
| AI background queue | Batch size 1, maximum concurrency 2, retry limit 3, retry delay 60 seconds, maximum wait 1 second. |
| Schedule | Existing 15-minute cron is configured. |
| Observability | Logs, traces and query-string redaction are enabled. |
| Assistant automation | Enabled, including record-open analysis; saved limits are 5 jobs per run and 200 attempts per day. |
| Work routing | Automatic assignment is enabled. Assignment requires a current eligible account and an explicit availability opt-in. |
| Public runtime check | The live health endpoint reports the exact rebuilt version and the expected feature flags. |
| Public review links | The confirmed Trustpilot listing and write-a-review links are available. |

## Sales test invitation

The existing **auapworld@gmail.com** account is active with the **Sales** role and completed password setup.

At the user's request, the invitation was resent from **info@auapw.com** on **November 29, 2026, at 2:13 AM IST** with the subject **“AUAPW Sales portal invitation — resent.”** Gmail returned the SENT label, and the sent message headers were verified. This confirms submission to Gmail; recipient inbox delivery has not been independently confirmed.

The message contains the current portal link and instructions to use the account's existing password. The account was not recreated and its password was not changed. This was an explicitly authorized send through the connected Gmail account; the portal does not yet have an automatic invitation-mail transport.

## Chatbot and company knowledge

The built-in AUAPW provider is configured through the existing AI binding. Personal chat and department assistants retrieve permitted published FAQs, rebuttals, history/playbooks and other company guidance.

The generated collection contains **127 articles across 16 categories**. Each request retrieves up to four relevant excerpts of up to 1,500 characters, with source links to full articles. Drafts, unpublished content and old revisions are excluded. Publication and access changes invalidate dependent saved answers.

The managed knowledge tables are present; the live database currently contains zero managed articles. The built-in reference collection is generated from repository content and does not require those database rows. No additional embedding or search-index service is required for the existing retrieval implementation.

### OpenAI and Claude setup

The adapters are implemented, but the live Worker has no provider secrets or explicit external model selections configured.

| Provider | Worker secret | Non-secret model setting |
| --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_CHAT_MODEL` |
| Claude | `ANTHROPIC_API_KEY` | `ANTHROPIC_CHAT_MODEL` |

Use an authorized provider account and a model compatible with the adapter's structured JSON output. Add credentials through secure Worker secret configuration; keep them out of source code, browser fields, emails and chat messages. The optional `CHAT_DEFAULT_PROVIDER` accepts `built_in`, `openai` or `anthropic`; the built-in provider already works as the default when available.

## Team assignment requirements

The live account directory currently has **zero active Staff-role accounts**. Buying and Support therefore have no configured department members. No users have opted into current work availability.

To complete department routing:

1. Create the actual team members as Staff accounts in **Team & users**.
2. An administrator selects their Buying and/or Support memberships in department routing settings.
3. Each person signs in, completes account security setup and marks themselves available when ready for work.

Closed-deal tasks can remain queued until an eligible department member is available. Sales ownership stays with the original customer record. Online presence and willingness to accept work are separate states.

## Phone and email integration boundaries

**JustCall:** the reviewed official dialer link is implemented. Personal preferences can store a JustCall account email and line reference. Call-history synchronization and webhook ingestion require an additional adapter and authorized JustCall configuration; no environment variable alone activates them.

**Email:** reviewed drafts, signatures and email-application handoff are implemented. Mailbox synchronization, server-side sending and automatic invitations require a chosen business-mail provider, authorized access and an implemented transport. The connected Gmail tool used to resend the requested test invitation does not install an ongoing mailbox integration inside the portal.

## Other remaining configuration and data

- **Google reviews:** confirm the correct listing/Place ID, configure `GOOGLE_PLACES_API_KEY` securely and explicitly enable the feed.
- **Trustpilot feed:** configure `TRUSTPILOT_API_KEY`, the matching business-unit ID and feed enablement. Confirmed public links already work.
- **BBB:** select the confirmed official company profile. No automated BBB feed is implemented.
- **Profit and loss:** managers/administrators must enter verified purchase, shipping and other actual costs. Unknown costs remain unknown.
- **Storefront:** the separate Next.js application and its commerce deployment are outside this native Worker build.

## Build and validation

| Check | Result |
| --- | --- |
| Runtime package | 20 modules, 1,355,119 combined module bytes |
| Syntax validation | 34 application and build modules passed |
| Package, configuration and compiled-UI tests | **59 passed, 0 failed** |
| Knowledge and chatbot tests | **73 passed, 0 failed** |
| Live operations schema | 33 tables and 32 indexes matched; no missing definitions or column/index-key conflicts |
| Identity readiness | All four zero-row schema probes passed |
| JSON package | 1,392,817 bytes |
| Gzip package | 430,071 bytes; expands exactly to the JSON package |

From `tools/auapw-operations-worker`, run `npm run package` to rebuild both deployment files and the accompanying indexes. Run `npm run index` to regenerate indexes for an existing verified package. Generated indexes include HTML and Markdown navigation, structured metadata, module hashes and SHA256SUMS.

The README was corrected to describe the current twenty-module bundle and index commands. Historical deployment receipts remain intact. This check made no live configuration or customer-record mutations; its only external write was the invitation resend explicitly requested during the review.
