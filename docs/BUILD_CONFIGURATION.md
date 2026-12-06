# Build and agent setup configuration

## Runtime and production build

The repository requires Node.js 24 or newer and pins pnpm to 9.15.9 in `package.json`. Root application CI and the Netlify Node setting use Node 24. Production application verification uses the repository build script, not a bare `next build`.

`scripts/build-production.mjs` builds Eve before Next on non-Vercel hosts. The installed Eve 0.80.1 Next integration starts its built `.output/server/index.mjs` during `next start`; the two-stage build supplies that runtime. On Vercel, `withEve` generates a separate Eve service in Build Output and the root build runs Next. The local framework references are `node_modules/eve/docs/guides/frontend/nextjs.mdx` and `node_modules/eve/docs/guides/deployment/self-hosting.md`.

Generated `.next`, `.eve` and `.output` artifacts are excluded from version control. Eve's public health route is independent of authenticated agent execution. `agent/channels/eve.ts` keeps its Vercel OIDC policy and development-only authenticator; it does not enable anonymous production sessions. The dashboard assistants use their separately protected Next.js API routes.

A successful source build establishes that the application packages and starts locally. It does not establish hosting-account deployment permission, live environment variables, provider access, database migrations or authenticated production behavior. Those are separate deployment checks.

### Local production smoke fixtures

`scripts/smoke-production.mjs` starts a local production-mode server on loopback.
When the local BetterAuth session secret is missing, the script supplies a fresh
cryptographically random secret only to that child process. When the effective
application/auth origin is missing, it supplies the local loopback origin. The
secret is neither printed nor persisted, and no hosting-provider settings change.
The JSON report lists the injected variable names and purposes and explicitly
records that live sign-in and customer accounts were not verified.

These fixtures let the credential-free CI job verify public page initialization
and anonymous access controls. They do not supply a database, provider API keys,
customer identities or authentication cookies. With no local database configured,
the public parts-chat probe requires an explicit unavailable response rather than
an invented empty catalog. Real authentication, live catalog contents, provider
delivery and deployment configuration require separate checks after access is
available. Host-specific checks use native HTTP so the requested host reaches the
local server instead of being replaced by the fetch client.

## Copilot setup correction

`.github/workflows/copilot-setup-steps.yml` previously contained a top-level list with an incomplete IBM Code Engine deployment action. It was not a valid GitHub Actions workflow and did not define the job Copilot expects.

The replacement defines the required single `copilot-setup-steps` job. It checks out source without persistent Git credentials, selects Node 24 and pnpm 9.15.9, and installs the locked dependencies with `--frozen-lockfile`. Its token has only `contents: read`. It contains no deployment command, provider secret, database migration, email action or production environment.

The workflow can be checked through a manual dispatch after it is on the default branch, and by pull requests changing the workflow or dependency manifest/lockfile. Copilot's GitHub Actions environment uses the setup from the default branch; publishing it only on a feature branch does not activate that environment setup.

This shape follows GitHub's official [development-environment setup documentation](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/customize-the-agent-environment), checked on 2026-11-28. The workflow is locally parsed and its job, permissions, versions and frozen install command are validated. A hosted GitHub Actions run is a separate check after publication.

## Health checks and live authorization

The health page now checks command storage and its audit, record activity, staff credentials, owner security settings, AI provisioning receipts and the source order checkout-details column. Schema probes select named columns with `LIMIT 0`, followed by a row count; they do not read password hashes, tokens or customer row contents. This detects missing migrations without attempting to apply them.

AI authentication readiness recognizes either `AI_GATEWAY_API_KEY` or an available `VERCEL_OIDC_TOKEN`, matching the installed Gateway SDK's API-key-first/OIDC fallback. It reports configuration presence, not a verified model call, account credit or quota. Invitation URL readiness validates the selected HTTPS URL and rejects embedded credentials; it does not contact the host or verify domain ownership. `CRON_SECRET` remains optional for a deployment that has no enabled scheduled work, with an explicit explanation that protected jobs reject requests when it is absent. `ADMIN_PASSWORD` is described as the owner bootstrap/fallback: a saved database password takes precedence, so an absent environment password alone is not a failed sign-in diagnosis.

Saved AI user-management approval now rechecks live authority after acquiring the command row lock. For an individual All-access staff user it locks the current staff and credential rows and compares active status, email, department, All access and the signed session version before any decision or receipt replay. Owner authorization is also reread after the wait. This closes the interval in which a staff grant or password could be revoked while a pending request waited for a command lock. Existing command ownership, approval expiry, stale-target checks, transactional audit and replay rules remain in effect.


## Analytics, CRM sync and content rollout

The shared Intelligence navigation adds native `/admin/analytics`, `/admin/crm-sync` and `/admin/content-studio` routes. Their APIs remain full-administrator-only. Public `/parts-guides` reads only explicitly published snapshots. Both dashboard homes consume the same read-only analytics report. The implementation uses the existing Next.js repository; no unrelated canvas or static prototype manifest is required.

New additive setup commands are `pnpm run migrate:crm-sync` and `pnpm run migrate:content-studio`, after the existing commerce, CRM, product-editor and order-operations schemas. Health checks cover their exact tables/columns without reading stored customer rows. Missing classification/content storage is unavailable, not an empty successful report. No runtime handler auto-migrates.

The CRM cron endpoint is scheduled daily at 13:40 UTC (19:10 Asia/Kolkata). It requires `CRON_SECRET` and explicit `AUAPW_CRM_SYNC_ENABLED=true`; the default is off. Each enabled run uses its own system identity and processes at most 100 pending/stale source records with a stable per-day receipt. No provider or customer message is sent by this job.

Content templates need no model credential. Optional layout selection uses the existing Gateway setup. `AUAPW_SUPPORT_PHONE` and `AUAPW_COMPANY_ADDRESS` are optional verified-company settings for unsent response drafts. The primary line remains the existing site-policy value.

The product editor now revalidates both owner and individual staff credential versions with the current transaction client after acquiring its shared catalog lock, before replaying a receipt or writing a draft/publication. This protects content handoff and direct product edits when access is revoked during a lock wait.
