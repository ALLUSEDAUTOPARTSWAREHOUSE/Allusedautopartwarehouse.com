# AUAPW configuration audit follow-up — December 6, 2026

## Scope and evidence status

This documentation-only follow-up compares the checked-in repository configuration and implementation notes on `main` with the priorities recorded below and the [November 29 configuration report](AUAPW_CONFIGURATION_2026_11_29.md). The repository reports are historical evidence. This review did not run tests, inspect a live deployment, query production services, or make production changes. Do not treat this document as a fresh deployment receipt or live status check.

No deployment, DNS change, customer-data operation, external provider call, or live test was performed for this update.

## Repository configuration cross-check

| Area | Checked-in source | Static comparison |
| --- | --- | --- |
| Worker runtime and bindings | `tools/auapw-operations-worker/wrangler.json`, `deployment.json`, and `preserved-runtime.json` | The files describe the native operations Worker, AI and queue bindings, staging service, source-record and identity database bindings, and separate operations database. These are source declarations, not confirmation of current Cloudflare settings. |
| Queue, schedule, and observability | Worker configuration and preserved runtime files | The checked-in queue limits, 15-minute schedule, logs, traces, and query-string redaction agree with the previously documented configuration. No live read-back was performed. |
| Data-access boundaries | `tools/auapw-operations-worker/README.md`, `src/team-users.js`, and `src/clerk-auth.js` | The documented model keeps source business-record browsing read-only, uses the existing identity store for staff identity, and keeps workflow state in OPS. Team provisioning is create-only. Clerk sessions map configured Clerk IDs to existing AUAPW staff IDs and resolve the account and role from the identity database; this is not evidence that separate storefront accounts or customer records have been migrated, merged, or deduplicated. No authorization test was run for this audit. |
| Build and test commands | Root `package.json` and `tools/auapw-operations-worker/package.json` | Root scripts delegate Worker build, test, check, and package commands to the nested Worker project. The scripts were inspected but not run. |
| Database schema counts | November 29 report and `tools/auapw-operations-worker/configuration-20261129-verified.json` | The 33-table/32-index check is a previously documented result. It was not independently recounted or revalidated for this follow-up. |

## Documented build priorities and repository comparison

These priorities are plans, not claims that work is complete or that fresh tests have passed.

1. **Database and authentication — partially supported by documented architecture; end-to-end unification remains unverified.** The operations portal is documented as using the existing source system for business records and the existing identity store for staff accounts, with a separate OPS database for workflow data. The Clerk integration maps external staff identities to existing AUAPW staff IDs rather than documenting a customer/account migration. The checked-in documentation explicitly says accounts and grants from the separate Next.js dashboard are not automatically linked. No evidence here proves a single customer identity across storefront and operations, duplicate prevention across systems, or fresh live authorization behavior.
2. **AI buying assistant — assistant scope exists; procurement automation is not established.** `tools/auapw-operations-worker/src/ai.js` defines a Buying assistant that reviews recorded requirements and supplier offers, identifies missing information, and suggests internal tasks. Its prompt expressly prohibits placing supplier orders. The existing configuration report describes email as drafts/application handoff only. Static review does not establish supplier email delivery, quotation ingestion, or complete purchase-order tracking.
3. **Sales and support — workflow features exist with configuration and integration limits.** The operations portal documents assignment, handoffs, internal conversations, activity, and assistant workflows. The November 29 configuration record reports automatic assignment enabled but says Buying/Support routing requires active staff accounts, department membership, and availability; at that recorded check, those members and availability opt-ins were absent. That is historical, not current live state. The same report documents JustCall dialer handoff without call-history sync and email drafts without inbox sync or server-side sending. Branded email delivery and fresh end-to-end communication/reminder verification are not established here.
4. **Website — storefront is separate from the Worker release.** The November 29 report says the Next.js storefront and its commerce deployment are outside the native Worker build. Repository product schema includes engine and transmission attributes, but this static check does not evaluate the premium design, purchasing UX, current storefront deployment, or live commerce behavior.
5. **Customer-to-delivery testing — not verified by this audit.** Earlier reports contain test results for particular Worker packages and focused suites. They are historical and do not prove the complete storefront-to-procurement-to-delivery workflow. No tests were run for this follow-up, and no new test evidence is claimed.

The November 29 configuration record remains the source for its recorded build, schema, runtime, and configuration results. Provider setup, staff membership/availability, external communication integrations, and the separate storefront remain documented dependencies or boundaries; their present status was not rechecked.

## Development privacy and repository visibility

GitHub reports this repository as **public**. This follow-up contains documentation only and adds no implementation code, credentials, or secret values. Keep internal implementation work in an approved private development location until a private repository or other suitable private location is available. This document does not establish that such a location exists. Treat any future configuration details added here as public.

## Validation boundary and release gate

This is a static comparison of checked-in files and previously recorded results. It does not establish current production state, prove customer/account deduplication, verify current staff availability or provider connectivity, demonstrate premium storefront behavior, or prove end-to-end customer-to-delivery operation. It does not replace the [master requirements index](AUAPW_MASTER_REQUIREMENTS_INDEX.md).

Before marking any priority complete, attach fresh test evidence, configuration status, and live verification results through an appropriately private development/release workflow. No new implementation, production change, deployment, DNS change, or live test is represented by this follow-up.
