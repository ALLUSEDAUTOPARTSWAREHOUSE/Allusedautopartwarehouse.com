# AUAPW configuration status and completion guide

Reviewed November 29, 2026 (IST; November 28 UTC). This document separates confirmed configuration from
provider access and end-to-end delivery. No credential value is included.

The current deployed Worker build is `2026.11.28-unified.6`. See the
[indexing and deployment report](AUAPW_INDEXING_DEPLOYMENT_2026_11_28.md) for the
latest source commits, deployment receipt and verified boundaries. The
[preceding final review](AUAPW_FINAL_REVIEW_2026_11_28.md) records the v5 release.

## Operations portal: verified runtime

Portal: <https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin>

The deployed Worker uses the existing AUAPW account and sign-in service. Live
zero-row queries verified all expected columns in 11 source tables and 14
operations tables. The source and operations databases remain separate. These
checks returned no customer rows and wrote no data. No new migration was needed
for the final access and configuration fixes.

The indexing audit also confirmed all 18 declared operations secondary indexes.
Article-specific knowledge history now uses its existing scoped index, while
global history retains its chronological index. No index migration was needed.

The assistant binding, queue producer and consumer, 15-minute schedule, logs and
traces were verified after rollout. The saved automation policy is valid:
enabled/on-open are true, maximum 5 jobs per run and 200 daily attempts. The
release preserves those existing settings; it does not increase their limits.

Settings now checks current binding/schema readiness. Missing or malformed
automation configuration pauses work and reports the problem. An administrator
can review and save settings to restore a missing policy row. A configuration
presence check does not trigger inference, provider requests or customer mail.

## Review providers

Configure public provider information at
<https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/reviews/settings>.
Enter API credentials only as server secrets in the existing Cloudflare Worker.

| Provider | Confirmed state | Required completion |
| --- | --- | --- |
| Trustpilot | The recovered `auapw.com` listing and write-review links are live. Retrieval is disabled. | Add authorized `TRUSTPILOT_API_KEY` with API entitlement; confirm the saved business-unit identity and explicitly enable/read the connection. |
| Google Maps | Connection code and configuration UI are deployed. No listing or secret is configured. | Confirm the exact AUAPW Place ID and official listing; add `GOOGLE_PLACES_API_KEY` authorized for Places API (New), then perform an explicit connection read. |
| BBB | Link configuration is available. No profile is selected. | Select the intended official profile. The portal supports links and does not retrieve a BBB feed. |

The Worker secret-name endpoint returned an empty list after the final audit
rollout. Therefore Google and Trustpilot API credentials are definitively absent
from this Worker. No provider review request was made during verification.

Two official BBB profiles appeared during the identity check:

- [AUAPW / All Used Auto Parts Warehouse, profile 91356343](https://www.bbb.org/us/tx/texas/profile/used-auto-parts/auapw---all-used-auto-parts-warehouse-0875-91356343)
- [All Used Auto Parts Warehouse, profile 91356312](https://www.bbb.org/us/tx/irving/profile/used-auto-parts/all-used-auto-parts-warehouse-0875-91356312)

Their profile identities and addresses differ. Neither was automatically
published. Choose the business profile AUAPW intends customers to use.

The optional `REVIEW_DAILY_BUDGET` server variable limits explicit reads. Builds
now check matching optional variable values between upload and Wrangler paths,
and deployments preserve unlisted dashboard variables and existing secrets.

## Separate Next.js application and Vercel

The primary project is `allusedautopartswarehouse.com`, team `teamauapw`.
It already uses Next.js and Node 24.x. Existing verified project domains include
the apex, `www`, and `admin.allusedautopartswarehouse.com`.

A fresh production deployment of verified source commit
`136cc30637711cf922265ddec4d783b1b99f9bd8` was rejected with HTTP **402**,
code **resource_creation_blocked**. Vercel explicitly reported that the account
is suspended and requires a valid payment method to reactivate the subscription.
The public homepage, robots file and sitemap also returned HTTP 402 with
`x-vercel-error: DEPLOYMENT_DISABLED`. The account restriction therefore affects
both new deployments and the public site's current availability.

The account owner must restore the AUAPW team's billing status through Vercel.
After reactivation, deploy the reviewed final source and verify the live homepage,
robots file, sitemap and authenticated application workflows. A successful local
production build does not establish a Vercel deployment or successful indexing.
No account transfer, billing change, bypass or duplicate hosting project was
attempted. The current workspace has no authenticated Vercel CLI fallback.

The primary project's environment metadata response was truncated upstream.
It confirmed `ADMIN_RESET_FROM`, `BLOB_READ_WRITE_TOKEN`, and Stripe public/secret
key names for production, preview and development. It cannot prove the presence
or absence of all other names. No decrypted values were requested. The two
secondary projects have no project environment entries and are not substitutes
for the configured primary project.

### Settings consumed by the current source

| Capability | Server configuration | Verification still needed |
| --- | --- | --- |
| Operations/account database | `DATABASE_URL` | Correct PostgreSQL database, reviewed schema migrations and live application access. |
| Administrator/customer session signing | `BETTER_AUTH_SECRET` or `ADMIN_SESSION_SECRET` | Configure the intended strong secret and verify current sign-in. |
| Owner account identity | `ADMIN_EMAIL` | Correct owner mailbox; saved owner password takes precedence over optional `ADMIN_PASSWORD` bootstrap. |
| Administrator recovery | `ADMIN_RESET_SECRET` | Dedicated reset-code secret and a successful owner-requested reset flow. |
| Account email sender | `ADMIN_RESET_FROM`, otherwise `EMAIL_FROM`, otherwise `RESEND_EMAIL_DOMAIN` | Valid non-test sender and provider-verified domain. |
| Sending mail | `RESEND_API_KEY` | Provider authorization and explicit recipient/delivery testing. |
| Invitation/callback origin | `AUAPW_PUBLIC_URL` or `BETTER_AUTH_URL` | Correct intended HTTPS application origin. |
| Private uploads/import recovery | `BLOB_READ_WRITE_TOKEN` | Correct private store, permissions and an authorized upload/recovery check. |
| Communications index | `JUSTCALL_API_KEY` plus `JUSTCALL_API_SECRET`; optional `RESEND_READ_API_KEY` | Provider-side access to the intended company account. |
| Received email index | `RESEND_RECEIVING_ENABLED=true` | Correct receiving domain/routing before enabling. |
| Protected scheduled jobs | `CRON_SECRET` | Authenticated invocation and recorded outcome for each intended job. |
| Native CRM matching | `AUAPW_CRM_SYNC_ENABLED=true`, plus cron and reviewed CRM schema | Explicit enablement and successful run; default remains off. |
| Shipment notifications | Mail configuration, cron, reviewed fulfillment schema and saved Auto-mode setting | Correct customer/order mapping and explicit delivery verification. |
| Google Ads | `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_DEVELOPER_TOKEN`, and access token or complete OAuth refresh configuration | Intended ad account, permissions and an authorized read. |
| Meta Ads | `META_AD_ACCOUNT_ID`, `META_ADS_ACCESS_TOKEN` | Intended ad account, permissions and an authorized read. |
| Optional assistant inference | `AI_GATEWAY_API_KEY` or runtime `VERCEL_OIDC_TOKEN` | Model access, credentials, credit/quota and a successful bounded request. |
| Card checkout | Stripe secret/public keys and `STRIPE_WEBHOOK_SECRET` | Correct mode/account, checkout, signed webhook and durable payment reconciliation. |

Use the primary project's secure environment settings to complete these fields.
Do not paste credentials into chat or a portal article. Existing credentials
should be checked before adding replacements. The local build has no production
customer authentication secret or database. Its credential-free build completes
but emits missing-secret diagnostics from BetterAuth. Local runtime checks supply
an ephemeral child-process-only secret and loopback origin when those settings
are absent; the report identifies those fixtures without storing the secret.
Anonymous sign-in and invitation pages now avoid initializing the database-backed
verifier when no session cookie exists. Any present session token still receives
full verification. These checks do not verify real customer authentication,
live catalog contents or email delivery.

## Release verification boundaries

- Local regressions cover controlled accounts and provider responses.
- Live portal checks verify the exact build, public review links, security headers,
  signed-out protected-route denial and runtime configuration.
- No real customer record, payment, invitation, message or review-provider read
  was created as a test.
- Manual orders remain internal unpaid operations records; the release does not
  connect them to payment, inventory reservation or storefront account orders.
- PR #310 remains separate from PR #309 and is not merged by this release.

## Technical references

- [Cloudflare deployment-variable preservation](https://developers.cloudflare.com/workers/wrangler/configuration/#source-of-truth)
- [Cloudflare Worker upload metadata](https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/)
- [Vercel account deployment restriction guidance](https://vercel.com/knowledge/why-is-my-account-deployment-blocked)
- [PR #310 checks](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/pull/310/checks)
