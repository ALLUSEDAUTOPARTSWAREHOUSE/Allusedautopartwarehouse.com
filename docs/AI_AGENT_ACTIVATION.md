# AUAPW embedded agents and deployment activation

## Deployment finding — 28 November 2026

The connected AUAPW Vercel team is `team_FCI4riAvNRbUDQGnsDOIw7q2` (`teamauapw`). The existing company project is `prj_uoRAdLFOUdEg85s6K0kTqqxikg2F`, named `allusedautopartswarehouse.com`, using Next.js and Node 24. Its reported live state was false. Recent successful deployments belong to older source commits, not this pull request.

A normal preview deployment request for the previously verified PR commit `bb7211168bb2272e915f21f0fd792ecd0a76d3cc` was attempted against that exact existing project and GitHub repository. Vercel rejected creation before a build started:

> 402 resource_creation_blocked: Your account has been suspended. To reactivate your subscription, add a valid payment method.

This is the current confirmed release blocker. Changing application code, choosing a different AI model, unpausing an old project or repeatedly retrying the same deployment cannot establish that billing reactivation has happened. The account owner must resolve the payment-method requirement in Vercel. No billing change, purchase, new hosting account, protection bypass or production-domain change was made. No authenticated Vercel CLI was available in the development workspace for the connector's mapped fallback.

The existing owner-private [CRM review](https://auapw-crm-review-20261128.auapw-1602.chatgpt.site/) is an independently published interface review with synthetic browser-memory records. It is not the company Next.js/PostgreSQL deployment, does not send invitations, and does not connect customer data or AI providers.

## Agents inside the company portal

The implementation uses the installed AI SDK and its server-side AI Gateway integration. OpenAI and Anthropic models operate through the same authenticated admin and staff endpoints. ChatGPT or claude.com consumer-account subscriptions are not application API credentials, and no consumer website is embedded into the dashboard.

The model selector preserves the existing deployment default and legacy choices while adding catalog-verified current OpenAI and Claude options. See [ASSISTANT_MODELS.md](./ASSISTANT_MODELS.md). Selecting a model never changes an account's role or record scope. The administrator can use account-management capabilities; Limited Sales, Support, Buying, Finance and Development assistants retain the allowed work for their own department.

## Required configuration

Use a reviewed isolated preview environment before enabling this code against company records. The project must have its base commerce schema, the additive migrations documented in [DASHBOARD_AI_ROLLOUT.md](./DASHBOARD_AI_ROLLOUT.md), and the staff invitation/provisioning schema. Runtime requests do not silently apply the new migrations.

Configure these values through protected deployment settings; do not paste values into chat or commit environment files:

| Capability | Configuration |
| --- | --- |
| Database and individual login | `DATABASE_URL`, existing owner authentication and the configured session-signing secret |
| Staff invitation origin | Verified company HTTPS origin in `AUAPW_PUBLIC_URL`, or `BETTER_AUTH_URL` fallback |
| Invitation email | `RESEND_API_KEY` and the intended verified sender configuration, including `ADMIN_RESET_FROM` where used |
| OpenAI / Claude through Gateway | `AI_GATEWAY_API_KEY`, or the installed SDK's Vercel OIDC authentication when deployed on Vercel |
| Optional default model | `AUAPW_ADMIN_AI_MODEL`; browser model choices remain an exact allowlist |
| Enabled scheduled jobs | `CRON_SECRET` and the relevant explicitly enabled feature settings |

An explicitly configured Gateway key takes precedence over OIDC even if that key is invalid. Configuration presence is not proof of authorization, provider credits, database migration success or inbox delivery. The connected environment-list response was truncated; it did not establish that missing-from-output keys are absent. The protected admin health page reports names and readiness checks without returning secret values.

## Build and release sequence

The root package pins pnpm 9.15.9 and the tested runtime is Node 24. Vercel now uses an explicit frozen-lockfile install. See [BUILD_CONFIGURATION.md](./BUILD_CONFIGURATION.md) for the corrected agent setup workflow and Eve/Next packaging.

After the payment-method requirement is resolved, build the exact reviewed PR revision in the existing project. Keep preview and production targets explicit. Confirm the deployment's commit, final ready state and logs; then verify individual admin/staff login, the email-only user flow with an authorized nonproduction recipient, recorded invitation status and a minimal provider response with no customer content.

The original recovered Cloudflare Worker is a separate TanStack/Workers/D1 application. It is preserved and must not be reported as a deployment of this Next.js/PostgreSQL branch.
