# Build and agent setup configuration

## Runtime and production build

The repository requires Node.js 24 or newer and pins pnpm to 9.15.9 in `package.json`. Root application CI and the Netlify Node setting use Node 24. Production application verification uses the repository build script, not a bare `next build`.

`scripts/build-production.mjs` builds Eve before Next on non-Vercel hosts. The installed Eve 0.80.1 Next integration starts its built `.output/server/index.mjs` during `next start`; the two-stage build supplies that runtime. On Vercel, `withEve` generates a separate Eve service in Build Output and the root build runs Next. The local framework references are `node_modules/eve/docs/guides/frontend/nextjs.mdx` and `node_modules/eve/docs/guides/deployment/self-hosting.md`.

Generated `.next`, `.eve` and `.output` artifacts are excluded from version control. Eve's public health route is independent of authenticated agent execution. `agent/channels/eve.ts` keeps its Vercel OIDC policy and development-only authenticator; it does not enable anonymous production sessions. The dashboard assistants use their separately protected Next.js API routes.

A successful source build establishes that the application packages and starts locally. It does not establish hosting-account deployment permission, live environment variables, provider access, database migrations or authenticated production behavior. Those are separate deployment checks.

## Copilot setup correction

`.github/workflows/copilot-setup-steps.yml` previously contained a top-level list with an incomplete IBM Code Engine deployment action. It was not a valid GitHub Actions workflow and did not define the job Copilot expects.

The replacement defines the required single `copilot-setup-steps` job. It checks out source without persistent Git credentials, selects Node 24 and pnpm 9.15.9, and installs the locked dependencies with `--frozen-lockfile`. Its token has only `contents: read`. It contains no deployment command, provider secret, database migration, email action or production environment.

The workflow can be checked through a manual dispatch after it is on the default branch, and by pull requests changing the workflow or dependency manifest/lockfile. Copilot's GitHub Actions environment uses the setup from the default branch; publishing it only on a feature branch does not activate that environment setup.

This shape follows GitHub's official [development-environment setup documentation](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/customize-the-agent-environment), checked on 2026-11-28. The workflow is locally parsed and its job, permissions, versions and frozen install command are validated. A hosted GitHub Actions run is a separate check after publication.

## Health checks and live authorization

The health page now checks command storage and its audit, record activity, staff credentials, owner security settings, AI provisioning receipts and the source order checkout-details column. Schema probes select named columns with `LIMIT 0`, followed by a row count; they do not read password hashes, tokens or customer row contents. This detects missing migrations without attempting to apply them.

AI authentication readiness recognizes either `AI_GATEWAY_API_KEY` or an available `VERCEL_OIDC_TOKEN`, matching the installed Gateway SDK's API-key-first/OIDC fallback. It reports configuration presence, not a verified model call, account credit or quota. Invitation URL readiness validates the selected HTTPS URL and rejects embedded credentials; it does not contact the host or verify domain ownership. `CRON_SECRET` remains optional for a deployment that has no enabled scheduled work, with an explicit explanation that protected jobs reject requests when it is absent. `ADMIN_PASSWORD` is described as the owner bootstrap/fallback: a saved database password takes precedence, so an absent environment password alone is not a failed sign-in diagnosis.

Saved AI user-management approval now rechecks live authority after acquiring the command row lock. For an individual All-access staff user it locks the current staff and credential rows and compares active status, email, department, All access and the signed session version before any decision or receipt replay. Owner authorization is also reread after the wait. This closes the interval in which a staff grant or password could be revoked while a pending request waited for a command lock. Existing command ownership, approval expiry, stale-target checks, transactional audit and replay rules remain in effect.
