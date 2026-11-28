# Staff users: limited and all access

Department role and access level are separate fields. Department roles are `sales_agent`, `support_team`, `buying_team`, `finance_team` and `developer_team`. `accessLevel: "limited"` keeps the current department and assignment restrictions. `accessLevel: "all"` grants the existing administration dashboard through a live staff-session check; it does not create an owner-account cookie. Owner password/security operations remain owner-only.

New profiles default to limited access. Existing rows receive the same default when the reviewed migration is applied. No existing user is automatically promoted. New all-access profiles and transitions from limited to all require `confirmAllAccess: true` in an authenticated, same-origin request. Department changes preserve access level unless an access change is explicitly submitted.

## Profile and login operations

The directory shows each person’s name, email, department role, Limited/All access, active status and invitation state. The create form defaults to **Email secure invitation**. It saves the profile first, retains its acknowledged stable ID, then sends a separate authenticated invitation request. The ordinary API profile POST and saved `prepareStaffCreation` command remain profile-only. The dedicated **Create user by email** form and server-bound current AI create/invite command can create a Limited account and attempt its setup invitation from only an email; see [email-only provisioning](./EMAIL_ONLY_STAFF_PROVISIONING.md). Optional direct password setup and profile-only saving remain explicit choices. A failed or uncertain invitation/password step never repeats profile creation.

Limited Sales and Support retain their assigned source orders/leads and permitted operational records; Support also has assigned chat. Limited Buying and Finance enter `/staff/operations`, with the live operations service restricting records to their own eligible assignments. Buying does not receive company-wide finance reports; Finance reads its scoped ledger and case evidence. Limited Development has planning and published knowledge, without customer records. All access remains a separate explicit grant to the existing admin dashboard. Individual users sign in through `/staff/login`, the supported alias of the unified login; the server chooses their home from the current role/access level.

PATCH and DELETE accept an optional `expectedUpdatedAt` value from the most recently loaded profile. A stale value returns a conflict without applying the request. The server uses its current administrator session for identity and ignores no untrusted extra fields: strict schemas reject actor fields, passwords in profile payloads, unsupported access levels, and unexpected arguments. Configured owner emails and aliases are reserved and cannot be used for new profiles or changed staff emails.

Profile creation, updates, deletion, credential changes and invitation creation write `staff_access_events` in the same database transaction as the relevant database change. Audit failures roll back the mutation. The audit stores stable actor and target IDs, access/role/status snapshots and changed field names. It excludes password hashes, invite tokens and freeform profile notes. Uncertain commit acknowledgments require refreshing the directory before retrying.

Changing role, access level, active status or email increments existing credential session versions and consumes unused invitations. Password changes also revoke existing sessions and unused invitations. Deletion removes the login credential and revokes unused invitations while preserving the audit. An all-access staff member cannot delete, deactivate or downgrade their own account. Another administrator must make those changes. Current staff authorization is rechecked under a database lock before staff-managed mutations.

## Secure invitation lifecycle

Invitations use `AUAPW_PUBLIC_URL` (or `BETTER_AUTH_URL`) as an explicitly configured HTTPS origin. Request Host/forwarded headers and temporary review-preview URLs do not determine email links. Configure the existing Resend API key and a verified sender through `ADMIN_RESET_FROM` or the normal mailer sender settings. Missing configuration is a Failed/not-attempted result rather than a claimed send.

`POST /api/admin/staff/:id/invite` requires a UUID `requestId` and accepts `expectedUpdatedAt`. The request ID is locked and bound to the authenticated actor, target and exact version input. The stored receipt is returned on an identical retry without another provider call. A different actor/target/payload using that ID gets a conflict. The provider also receives `staff-invitation/<requestId>` as its idempotency key. A staff account can receive at most ten new invitations per 24 hours, separated by at least one minute. Refreshing an existing request does not send mail or consume the rate allowance.

Tokens contain 32 random bytes, are stored only as a secret-bound SHA-256 digest, expire after 72 hours and can be consumed once. New links put the token in a URL **fragment**, so it does not enter server request URLs. The setup page captures and immediately clears the fragment (and supports/clears old query links), uses no-referrer metadata, and sends the token only in a bounded same-origin POST body. Admin/staff pages do not mount public Analytics, SpeedInsights or customer widgets; telemetry callbacks also discard private-path events after a public-page navigation. Tokens/passwords are excluded from audit, AI tools and raw provider/error logs.

The dashboard uses these distinct states:

| State | Evidence |
| --- | --- |
| Not invited | No stored invitation exists. |
| Pending | A valid setup link exists; account setup is incomplete. Provider acceptance, sending and unknown acceptance are separate subtext. |
| Accepted | The recipient completed password setup in the same transaction that consumed the link, changed credentials and wrote the audit event. |
| Failed to send | Email was not attempted or the provider explicitly rejected it. The unused link is revoked. |
| Revoked | An unused link was explicitly revoked or invalidated by an access/profile/password change. |
| Expired | An unused link passed its expiry time. |

“Accepted by email provider” never becomes Accepted account setup, nor a claim of inbox delivery. A timeout is Unknown/Pending and leaves the link valid; there is no automatic resend. A prepared request whose process disappeared is shown as unknown after one minute. Refresh with `GET /api/admin/staff/:id/invite` (optionally `?requestId=<uuid>`). `DELETE` revokes unused links and is audited transactionally. Explicit Resend uses a fresh request ID and invalidates previous unused links before sending. A recipient can complete setup even if the delivery acknowledgment was lost; setup acceptance takes precedence in the displayed lifecycle. Provider-result/audit storage failures tell the administrator to refresh the same request before any resend.

Password setup locks the current active staff record, validates its current supported department, consumes the unexpired token, writes the password hash/session version, and records `invitation_accepted` in one transaction. A failed credential or audit write rolls back consumption. Browser-provided roles/access levels are rejected. Setup clears both existing account cookies and directs the person to their own staff login.

## Migration and rollout

Review `scripts/staff-access.sql`, then run `pnpm run migrate:staff-access` against the intended database with its configured `DATABASE_URL`. The migration is explicit and is not run by profile request handlers. The existing staff directory must already exist. It adds the constrained `access_level` column, a normalized-email unique index, audit storage, credential/invitation table shapes, and actor-bound `staff_provisioning_requests` receipts for email-only creation. Invitation fields include request IDs, provider delivery evidence and a separate completed-setup timestamp. Re-run the reviewed idempotent staff-access migration for these extensions; existing consumed legacy links are not fabricated as accepted. Existing duplicate normalized emails stop the migration for review; no staff records are merged or deleted to force uniqueness.

Apply the separate admin-command migration as well when enabling AI staff commands. The staff-access migration does not replace `scripts/admin-commands.sql`, and the command migration does not provision access audit storage. Missing required access storage fails closed with a useful 503 response instead of an unrecorded successful change.

## Verification

`node --test scripts/staff-management.test.cjs scripts/team-user-form.test.cjs scripts/staff-auth-access.test.cjs scripts/staff-invitation-privacy.test.cjs scripts/invite-only.test.cjs` covers strict confirmation, limited defaults, duplicate/stale handling, stable actors, self-protection, transaction rollback, session and invite revocation, partial profile/credential saves, origin and body limits, five-role login boundaries, exact invitation replay, unknown/rejected delivery states, setup acceptance, fragment privacy, private telemetry filtering, and honest invitation results. Local SQLite fixtures preserve the source SQL predicates while translating narrow PostgreSQL syntax. Email delivery is mocked. These tests do not replace migration verification against an isolated PostgreSQL instance or an authorized nonproduction login check.
