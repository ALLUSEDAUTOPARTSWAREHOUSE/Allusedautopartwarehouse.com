# Marketing investment, expenses and platform sync

The main `/admin/workspace` includes a saved marketing summary, with the full workspace at `/admin/marketing`. The implementation uses the existing administrator identity and PostgreSQL database. It provides an internal investment/expense ledger, read-only provider spend synchronization and explicitly reviewed changes to existing provider budgets.

## What the amounts mean

| Amount | Source and meaning |
| --- | --- |
| Recorded investment | An internal entry supplied by an administrator. Saving it does not move funds or charge a card. |
| Manual expense | An internal bookkeeping entry with date, category, platform and optional reference. It is not a verified bank transaction. |
| Synced ad spend | Daily cost returned by the selected provider account for the requested reporting dates. It is not an invoice settlement or attributed sales total. |
| Approved daily budget | A requested spending limit for one existing provider budget/ad set. It is not a deposit or transfer into the ad account. |

Manual expenses and provider spend remain separate because a recorded invoice may already include the same ad spend. They are not automatically added into a purported profit or loss. USD, INR, EUR, GBP, CAD and AUD stay separate; the code performs no currency conversion. Decimal amounts are parsed into exact integer micros rather than binary floating-point arithmetic.

Ledger writes use a request UUID, a payload fingerprint and the authenticated actor. Repeating the exact request is idempotent; reusing it for another amount or another actor fails. Each write and its audit event commit in one transaction. A lost commit acknowledgment directs the operator to check the saved record before creating another entry.

## Google Ads configuration and scope

Configure `GOOGLE_ADS_CUSTOMER_ID` and `GOOGLE_ADS_DEVELOPER_TOKEN`, together with either a valid `GOOGLE_ADS_ACCESS_TOKEN` or all of `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET` and `GOOGLE_ADS_REFRESH_TOKEN`. The refresh flow uses Google's fixed OAuth endpoint. `GOOGLE_ADS_LOGIN_CUSTOMER_ID` is optional for the intended manager-account authorization. `GOOGLE_ADS_API_VERSION` defaults to `v26`.

The account is read to verify its ID, currency and reporting time zone. Daily spend uses `metrics.cost_micros` and `segments.date` for a range of at most 31 days. Incomplete, foreign-account, inconsistent-currency or duplicate-day responses are rejected before replacement. An empty result must still be a valid completed provider report.

Budget changes target an existing enabled `campaign_budget` with `DAILY` period. The preview identifies the exact account, budget ID, previous/requested amounts, currency and shared-budget scope. A shared budget can affect multiple campaigns; that scope is retained in the saved preview. Mutation changes only `amount_micros` on that exact resource. The integration does not create campaigns, change targeting, activate ads or transfer account funding.

References: [search and SearchStream](https://developers.google.com/google-ads/api/rest/common/search), [campaign budgets](https://developers.google.com/google-ads/api/docs/campaigns/budgets/create-budgets), [release notes](https://developers.google.com/google-ads/api/docs/release-notes).

## Meta Ads configuration and scope

Configure `META_AD_ACCOUNT_ID` and `META_ADS_ACCESS_TOKEN` for the intended existing account. `META_GRAPH_API_VERSION` defaults to `v27.0`. Account identity, currency and time zone are validated before reading spend or a budget. Daily Insights spend is read with `time_increment=1`; incomplete pagination is rejected rather than silently truncating the report.

Budget changes support existing active or paused ad sets with their own daily budget. Lifetime budgets and campaign-budget-controlled ad sets are rejected because changing them would require a different scope. Supported currencies use two decimal minor units and amounts must fit that precision. Only the exact ad set's `daily_budget` is sent. Status, creative, targeting and account funding remain unchanged.

References: [ad-account Insights](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights), [ad set reference](https://developers.facebook.com/docs/graph-api/reference/ad-campaign/).

## Saved budget review and unknown outcomes

Preparing a change reads the actual provider budget and saves its fingerprint with a 15-minute review window. It performs no provider mutation. Only the same authenticated administrator can approve or deny that saved proposal. The decision body contains the proposal ID and decision, not replacement amounts. The server rereads the current budget before execution; a changed account, amount, state or scope makes the preview stale.

The database claims the proposal before the external request and prevents another executing or unknown proposal for the same platform/account/target. A successful response is followed by a provider read of the requested amount and currency. Unknown network or acknowledgment outcomes remain `unknown` and are never automatically retried. Reconciliation is read-only; an executing proposal has a three-minute cooldown before reconciliation can inspect it. A completed, failed, denied, stale or expired result cannot be downgraded by a late concurrent response.

AI tools can report the saved financial evidence. They cannot approve a budget, move money, change Auto sync or call the provider mutation method. The financial workspace's review control is the execution boundary.

## Spend synchronization and schedule

Manual sync covers the chosen date range. In one transaction, a complete provider report replaces that account's rows in the range and records its freshness watermark and audit event. A genuinely empty complete report removes obsolete rows for that range. Overlapping-window watermarks prevent a slower old report from reintroducing stale spend, including after a newer empty report. No fabricated zero-value day is needed.

Automatic spend sync defaults off. An administrator can enable it separately for each configured provider. `/api/cron/marketing` accepts only `Authorization: Bearer $CRON_SECRET`; the checked-in Vercel schedule is daily at **13:35 UTC**. Each run reads the recent seven-day window to pick up provider revisions. The provider's account time zone still controls each reporting day. Auto sync never executes budget changes. The embedded summary refreshes saved data while visible; browser polling is not a provider spend sync.

The daily schedule does not assume access to more frequent Vercel Cron execution. See [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) before changing the frequency.

## Setup and verification

Review `scripts/marketing-finance.sql`, then explicitly run `corepack pnpm run migrate:marketing-finance` against the intended preview database. The migration adds ledger, spend, reporting-window, settings, proposal and audit tables. Request handlers do not run migrations. All mutations require current owner/All-access authorization, same-origin bounded JSON and strict validation. Secrets remain server-side, provider hosts are fixed, redirects are rejected, and raw provider errors are excluded from responses.

Run `node --test scripts/marketing-finance.test.cjs scripts/marketing-providers.test.cjs scripts/marketing-ui.test.cjs`. These checks use local SQL fixtures and mocked providers; they perform no funding, budget change, account read or production database migration. Actual credentials, provider permissions, a deployed scheduler and a reviewed PostgreSQL migration remain runtime release checks.
