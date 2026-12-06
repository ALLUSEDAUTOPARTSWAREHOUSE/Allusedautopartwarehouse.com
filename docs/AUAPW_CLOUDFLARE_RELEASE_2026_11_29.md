# AUAPW Cloudflare portal release — November 29, 2026

## Outcome

The existing AUAPW operations portal was rebuilt and deployed directly to
Cloudflare Workers. The active release is **2026.11.29-cloudflare.1**. Cloudflare
accepted the deployment on **November 29, 2026, at 12:30:06 AM IST**
(`2026-11-28T19:00:06.278918Z`) and routes 100% of this Worker's traffic to the
new version.

- [Admin portal](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin)
- [Live release health](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/health)
- [Customer reviews](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/reviews)

Vercel was not used to build, package, or publish this release.

## What changed

The root repository previously exposed only its Next.js/Eve production build
under `npm run build`. The native operations Worker was a separate nested
project. Explicit root commands now select the Cloudflare portal:

```sh
npm run build:cloudflare
npm run test:cloudflare
npm run check:cloudflare
npm run package:cloudflare
```

These commands require Node 24 or later and no third-party build dependencies for
the native Worker. The separate Next.js build command retains its existing role.

The new upload packager verifies exactly twelve modules, their byte counts and
SHA-256 hashes, and their current source contents. It validates deployment
metadata against the preserved account, Worker, database, sign-in, queue, cron,
and observability configuration. It also rejects changes made after building
to the UI templates, canonical knowledge sources, and build generators.
Output is deterministic JSON and gzip, with no runtime credential values.

The existing GitHub Worker verification job now exercises upload packaging.
This CI step prepares and verifies an artifact; it does not publish a Worker.

## Features retained

The release retains manual lead and order creation, the thirteen record
workspaces, the seven department assistants, AUAPW branding, and review settings.
The knowledge collection still contains 127 articles across sixteen categories.
Assistant workspaces retain published guidance, FAQs, rebuttals, and history
playbooks, with administrator access to drafts, complete-text upload, and saved
revisions.

Manual orders remain operations records. Payment collection, inventory
reservation, storefront customer orders, and external messaging are separate
integrations.

## Verification performed for this release

| Check | Result |
|---|---|
| Native Worker regression suite | **274 / 274 passed** |
| Application and build JavaScript syntax | **19 modules passed** |
| Lint of changed JavaScript files | **0 errors, 0 warnings** |
| Patch whitespace validation | Passed |
| Packaged Worker module integrity | All 12 modules verified |
| Live source schema for 13 workspaces | All checks passed; zero customer rows read or written |
| Operations schema/index inspection | All 18 declared indexes present; no migration required |
| Cloudflare deployment | Active version serving 100% of Worker traffic |
| Live `/health` | `ok: true`, exact new build |
| Live admin page | AUAPW sign-in interface rendered |
| Anonymous session and knowledge access | Sign-in required; private knowledge denied |
| Public customer reviews page | Rendered with Trustpilot profile and review links |
| Public review-link API | `storageReady: true`; expected Trustpilot links |
| Post-deploy runtime comparison | Bindings, compatibility, logs/traces, cron, and queue preserved |

The initial isolated-worktree lint attempt could not resolve `next/babel`.
After linking the already installed repository dependencies into that worktree,
the changed-file lint completed successfully. No dependency versions changed.

The browser checks used signed-out access. No existing credential was read or
submitted. Private create/edit workflows were covered by controlled local
fixtures; they were not exercised as authenticated live business writes.
No customer record, customer message, provider review request, model request,
or database migration was created by release verification.

## Deployment identity and recovery

| Item | Value |
|---|---|
| Worker | `auapw-admin-preview` |
| Source commit | `5be9ebc4ff57facae319cb3ef93d0e0e77d6ac33` |
| Verified source tree | `40ef5c36872d7d9761c510d91e4a6593a016369a` |
| Deployment | `9bc60517-c6b7-4be0-8090-e3ea1cbdfcbc` |
| Active Worker version | `091b0a7b-07a7-4225-b7ed-85a29a3a8114` |
| Previous Worker version | `a6561113-3a67-453c-a4cb-d6253c3c27d9` |
| Gzip package SHA-256 | `808718d8eacaaf23a48667ea0e4565471fae625e2dfba8cc18c314a9cf8315f2` |
| Gzip package size | 317,130 bytes |
| Worker module size | 896,179 bytes |

The source tree published through GitHub matched the locally staged tree
exactly. The upload transport verified the gzip hash and every module hash
before submitting the multipart Worker upload. The previous active version was
checked immediately before publishing, preventing an unnoticed concurrent
release from being overwritten.

The existing source and operations database bindings remain separate. No DNS,
domain, account credential, provider configuration, or database content was
changed. Existing runtime variables and secrets are preserved by deployment
metadata. The queue and fifteen-minute schedule match the pre-deploy snapshot.

Recovery uses the recorded previous Cloudflare Worker version. This release
applied no database migration, so a code rollback does not require a data
rollback.

## Remaining scope

This release deploys the **native Cloudflare operations portal**. The root
Next.js/Eve application has not been migrated or deployed by this release;
its accounts and commerce data have not been merged into the Worker portal.

Google review credentials/company identity, Trustpilot API access, the correct
BBB company profile, and external communications still require their authorized
provider configuration. Existing Trustpilot public links work without enabling
a review-content API feed. No successful authenticated provider delivery is
claimed.

This release was deployed from the PR #310 branch while that PR was still
open. PR #310 was merged into `main` later, on November 29, 2026 at 04:27:57
IST, as merge commit `315b2fc67518492cca1b7dec289242d73b1c6352`.

The machine-readable evidence is
[`release-20261129-cloudflare.json`](../tools/auapw-operations-worker/release-20261129-cloudflare.json).
