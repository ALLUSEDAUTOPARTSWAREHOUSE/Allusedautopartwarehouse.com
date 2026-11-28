# Staff users: limited and all access

Department role and access level are separate fields. Existing roles remain `sales_agent`, `support_team` and `developer_team`. `accessLevel: "limited"` keeps the current department and assignment restrictions. `accessLevel: "all"` grants the existing administration dashboard through a live staff-session check; it does not create an owner-account cookie. Owner password/security operations remain owner-only.

New profiles default to limited access. Existing rows receive the same default when the reviewed migration is applied. No existing user is automatically promoted. New all-access profiles and transitions from limited to all require `confirmAllAccess: true` in an authenticated, same-origin request. Department changes preserve access level unless an access change is explicitly submitted.

## Profile and login operations

The directory API returns complete profile fields, `accessLevel`, and `createdAt`/`updatedAt` timestamps. POST creates only the directory profile and returns its stable ID. Setting a password and sending an invitation remain separate operations. The UI must retain a successful profile result if credential provisioning subsequently fails; retry the password endpoint for that ID instead of creating another user.

PATCH and DELETE accept an optional `expectedUpdatedAt` value from the most recently loaded profile. A stale value returns a conflict without applying the request. The server uses its current administrator session for identity and ignores no untrusted extra fields: strict schemas reject actor fields, passwords in profile payloads, unsupported access levels, and unexpected arguments. Configured owner emails and aliases are reserved and cannot be used for new profiles or changed staff emails.

Profile creation, updates, deletion, credential changes and invitation creation write `staff_access_events` in the same database transaction as the relevant database change. Audit failures roll back the mutation. The audit stores stable actor and target IDs, access/role/status snapshots and changed field names. It excludes password hashes, invite tokens and freeform profile notes. Uncertain commit acknowledgments require refreshing the directory before retrying.

Changing role, access level, active status or email increments existing credential session versions and consumes unused invitations. Password changes also revoke existing sessions and unused invitations. Deletion removes the login credential and revokes unused invitations while preserving the audit. An all-access staff member cannot delete, deactivate or downgrade their own account. Another administrator must make those changes. Current staff authorization is rechecked under a database lock before staff-managed mutations.

Invitations use the configured public HTTPS origin. Tokens are never returned by the admin endpoint. A rejected email request revokes that specific invitation token and records the failure. The response says when the email service accepted a request; it does not claim delivery to the recipient.

## Migration and rollout

Review `scripts/staff-access.sql`, then run `pnpm run migrate:staff-access` against the intended database with its configured `DATABASE_URL`. The migration is explicit and is not run by profile request handlers. The existing staff directory must already exist. It adds the constrained `access_level` column, a normalized-email unique index, audit storage, and the existing credential/invitation table shapes. Existing duplicate normalized emails stop the migration for review; no staff records are merged or deleted to force uniqueness.

Apply the separate admin-command migration as well when enabling AI staff commands. The staff-access migration does not replace `scripts/admin-commands.sql`, and the command migration does not provision access audit storage. Missing required access storage fails closed with a useful 503 response instead of an unrecorded successful change.

## Verification

`node --test scripts/staff-management.test.cjs scripts/team-user-form.test.cjs scripts/invite-only.test.cjs` covers strict confirmation, limited defaults, duplicate/stale handling, stable actors, self-protection, transaction rollback, session and invite revocation, partial profile/credential saves, origin and body limits, and honest invitation results. Local SQLite fixtures preserve the source SQL predicates while translating narrow PostgreSQL syntax. Email delivery is mocked. These tests do not replace migration verification against an isolated PostgreSQL instance or an authorized nonproduction login check.
