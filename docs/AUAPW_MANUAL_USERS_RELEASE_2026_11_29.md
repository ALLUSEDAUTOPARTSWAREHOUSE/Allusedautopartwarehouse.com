# AUAPW manual team users — Cloudflare release

## Live result

The native operations portal now includes **Create user manually** on the
administrator dashboard and in **Team & users**. The feature was missing from
the prior portal: its team directory could only display existing accounts.

- Build: `2026.11.29-cloudflare.2`
- Deployed: November 29, 2026, at **12:48:15 AM IST**
  (`2026-11-28T19:18:15.132629Z`)
- Worker: `auapw-admin-preview`
- Active version: `96d1a04b-6087-4bcb-b4a6-a16df9c38f63`
- Deployment: `0a73c45a-e634-4ec7-9ee3-df29bc544f22`
- Traffic: **100%**
- Source commit: `e2b93a114948052efd2725b5b05e3fa751df8e4c`
- Source tree: `514b2008a83d73f55dd65a88f48a96420c140ae3`

Open [Team & users](https://auapw-admin-preview.jolly-poetry-b8b3.workers.dev/admin#/admin/users)
with an administrator account. Existing open tabs need a refresh to load the new
browser code. The creation control is intentionally unavailable to Sales, Staff,
and Manager accounts.

The source is saved on [PR #310](https://github.com/ALLUSEDAUTOPARTSWAREHOUSE/Allusedautopartwarehouse.com/pull/310),
which remains open and unmerged. This release deploys directly to Cloudflare.
The separate Next.js application was not part of this deployment.

## Account creation

Administrators enter a name, email, role, temporary password, and password
confirmation. Supported roles are Sales, Staff, Manager, and Administrator.
Accounts are created in the existing sign-in system so they can authenticate
with the portal's **Email & password** method.

New accounts are active and require a password change. The current source
authentication policy determines any required authenticator enrollment. A normal
manually created user first opens the
[AUAPW account sign-in page](https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/login),
changes the temporary password, completes required security setup, and then
returns to the operations portal.

The form is create-only. An email already in use is rejected without resetting
the existing password, changing its role, or changing its active status. A saved
request receipt prevents a repeated request from creating another account or
changing the original password. The UI explicitly explains that the original
password remains in effect when it recovers a prior success.

An uncertain submission is checked through the receipt endpoint. The browser
does not automatically repeat a credential write. Password values are cleared
after submission and are not persisted in browser storage, public receipts,
activity details, or source files.

## Storage and authorization

The existing `READ` binding continues to serve business-record reads. The new
explicit `IDENTITY` alias points to the same authoritative staging D1 database
for limited team-account provisioning.

The application provisions an account, source audit event, and creation receipt
in one D1 batch. These are inserts into `users`, `audit_log`, and
`portal_user_creation_requests`. Its account-provisioning module contains no
existing-account update or upsert.

The additive `users-schema.sql` migration was applied to the identity database.
The receipt table, actor index, and foreign-key check were verified. Existing
users and business tables were not migrated or rewritten.

The creation API checks the existing authentication session, required security
setup, same-origin/CSRF protections, administrator role, input fields, and body
size. It revalidates the session after password hashing and checks individual
administrator authority again in the write transaction.

The earlier account service's staff-save operation could reset an existing
email. This implementation uses a separate create-only path to preserve the
expected behavior of a new-user form.

## Explicitly requested Sales test invitation

After the user explicitly requested a Sales test account and an invitation, one
new active Sales account was created through authorized Cloudflare management.
The source audit accurately identifies that management operation; it does not
pretend that an authenticated browser form submitted the account.

The live operation inserted the new account, audit entry, creation receipt, and
a password-setup token record in one batch. Each insert reported one change.
The account role, active status, required first password change, audit, receipt,
and unused setup-token expiry were then read back and verified.

A one-off invitation was sent through the connected Gmail account. Gmail
returned a message ID with the **SENT** label. The invitation uses the existing
AUAPW password-reset page so the recipient can choose their own initial password.
The setup token is single-use and expires after 30 minutes. Its raw value was
sent only in the invitation, and only its SHA-256 digest is stored in the
authentication database.

The recipient address, raw setup token, password material, and private mail
identifier are excluded from this public report and release receipt. The
recipient completes password choice and Sales sign-in independently.

This one-off email does **not** enable automatic invitation emails in the
portal. The existing staging reset-request function was not invoked because
its additional Telegram notification was outside the requested email action.
No unrelated message or notification was sent.

## Verification

| Check | Result |
| --- | --- |
| Native Worker regression suite | **314 passed, 0 failed** |
| Application/build JavaScript syntax | **21 modules passed** |
| Focused lint of changed JavaScript | **0 errors, 0 warnings** |
| Validated deployment package | **13 modules; checksums verified** |
| Live health | Correct build; `manualUserCreation: true` |
| Deployed source | New control, navigation, backend module, and route present |
| Anonymous creation-receipt access | Denied |
| Additive identity schema | Table/index present; foreign-key check clean |
| Live requested Sales account | Active Sales role; audit and receipt verified |
| One-off invitation | Gmail returned **SENT** |
| Existing resources | Prior bindings, cron, queue, and observability preserved |

The browser form's authenticated administrator workflow was tested with controlled
fixtures. No live administrator browser session was available for submitting that
form. The requested live test account was provisioned through authorized
management access, using the same existing identity store and credential format.
Recipient inbox delivery, password choice, and first Sales login were not
independently confirmed.

## Recovery

The prior Worker version remains
`091b0a7b-07a7-4225-b7ed-85a29a3a8114`, from deployment
`9bc60517-c6b7-4be0-8090-e3ea1cbdfcbc`. A code rollback must preserve the
identity records and receipt schema; removing the code does not remove a user's
account or undo a sent email.

Machine-readable deployment evidence is recorded in
`tools/auapw-operations-worker/release-20261129-manual-users.json`.
