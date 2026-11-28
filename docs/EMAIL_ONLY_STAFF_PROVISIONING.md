# Create and invite a staff user by email

An authenticated administrator can enter only an email in **Create user by email**. This creates an active **Sales / Limited** staff profile, uses the exact normalized email as its provisional display label, and attempts the existing secure setup invitation. The recipient chooses their own password. An administrator can replace the provisional label in Users & access when the person's name is known; the current invitation setup form asks only for a password. This workflow never generates a human name or asks the administrator to share a password.

The dedicated form may explicitly select Sales, Support, Buying, Finance or Development. Its access level is always Limited. All dashboard access and changes to existing users continue through the existing explicit controls and saved-command approval boundary.

## API contract

`POST /api/admin/staff/provision` accepts a strict JSON body, at most 2 KiB:

```json
{
  "intent": "create_limited_staff_and_invite",
  "requestId": "75165bd0-58e0-4f5a-a90b-c3493fbf259f",
  "email": "person@example.com"
}
```

Optional `role` is one of the five department roles. Optional `name` is a bounded, explicit name; otherwise the exact email is the provisional label. The request rejects access-level, password, actor and unsupported fields. Email is trimmed, lowercased and validated. Owner-account addresses are reserved.

The result is the shared `StaffProvisioningResult` DTO in `lib/staff-provisioning-policy.ts`: the exact saved profile, request/invitation IDs, invitation evidence, `provisioningStatus`, source link `/admin/team`, and a factual message. `profileCreated: true` records that this workflow originally created the profile; `duplicate: true` identifies a replay/read, not a second user. A new result returns HTTP 201, and a replay returns 200. `success: true` confirms the persisted profile receipt; it does **not** establish that email was delivered or account setup finished.

`GET /api/admin/staff/provision/:requestId` reads only. It is restricted to the administrator identity that created that receipt. An absent or another actor's receipt returns 404 `PROVISIONING_NOT_FOUND`. It never sends an invitation or creates a profile. Authentication/authorization still apply to every failure and status read, with private no-store responses.

Errors return `{ error, code, sourceUrl: "/admin/team" }`. An existing normalized email returns 409 `STAFF_EMAIL_EXISTS`. The service does not reuse the account, reset its credentials, reactivate it, change its department or grant, or automatically send another invitation. A UUID reused with another input or actor returns 409 `PROVISIONING_REQUEST_CONFLICT`.

## Evidence shown to the administrator

| State | Meaning |
| --- | --- |
| Pending | Profile is saved. The invitation may be awaiting its attempt, in progress, or accepted by the email provider. Provider acceptance does not prove inbox delivery. |
| Accepted | This exact invitation was consumed by completed password setup. A later legitimate name edit does not invalidate acceptance while identity and grant remain unchanged. |
| Failed | The provider explicitly rejected the invitation. The unused link is revoked and the saved profile remains. |
| Unknown | Email acceptance could not be established, including an ambiguous timeout or inability to record a provider result. No automatic repeat send occurs. |
| Blocked | Configuration, changed profile/grant, an intervening invitation/credential change, expiry or revocation requires directory review. The account is retained. |

A mail failure never rolls back the already saved user. Definite failed sends require an explicit later resend through Users & access. Unknown sends retain their request IDs and require status review; retrying the provisioning request does not create a fresh invitation or repeat the provider call. A deleted saved profile is reported as removed and never silently recreated.

## Atomicity and authorization

The profile, `staff_created` audit event and `staff_provisioning_requests` receipt are committed in the same PostgreSQL transaction. Request/email advisory locks and the normalized-email unique index handle concurrent requests. A failed audit or missing receipt schema rolls back the profile and prevents email. If commit acknowledgement is lost, the caller retains and retries the same request UUID so the durable receipt can recover the original account.

Before creation, reads and invitation preparation, the server verifies the authenticated actor again under the transaction's locks. All-access staff checks include active status, identity, department, current All access and credential session version. Owner checks use the already authenticated owner session version against `admin_security_settings` with the same transaction client. The code does not re-enter the pool to authenticate while holding transaction locks.

Email runs only after the profile transaction commits. Its separate, fixed invitation UUID uses the existing invitation receipt, provider idempotency key, single-use secret-bound token hash, 72-hour expiry and status audit. The internal provisioning guard will not replace an unrelated invitation or already configured credentials. Profile version/grant checks prevent retry from inviting a changed identity or access level. Token values are absent from receipts, AI results, logs and audit metadata. Setup links use the configured trusted HTTPS origin and fragment-token flow; they are never derived from an arbitrary request Host.

## Embedded assistant behavior

The administrator may write a clear command such as:

- `Create user person@example.com`
- `Please create a new sales user person@example.com and send a setup invitation`
- `Add buying staff member person@example.com`
- `Invite person@example.com`

The server recognizes this small grammar only in the current user message of a new submit. It derives a stable UUID from the administrator, chat, current message and exact normalized intent. The model receives `provisionLimitedStaffByEmail` only for that request. The tool accepts an empty strict object; recipient, role, Limited access and retry ID are bound in its server closure. Model-generated recipient/grant arguments cannot select another user.

A bare email in general chat, an email found in customer data, copied/quoted content, tool output, old conversation turns, approval resumes, regenerated responses and All-access requests do not enable this tool. The dedicated email form gives bare-email entry an explicit create-and-invite purpose. Staff assistants have no provisioning tool. Existing stored staff/access previews and catalog approval behavior are unchanged.

The language model is optional for the dedicated form. The same form, backend checks and invitation evidence work without a configured model provider. No ChatGPT or Claude consumer subscription supplies API credentials to the application.

## Installation and verification

Apply the reviewed `scripts/staff-access.sql` using the repository's existing `migrate:staff-access` workflow in the intended database before enabling this feature. The migration adds `staff_provisioning_requests`; it retains the existing normalized-email uniqueness requirement and does not merge accounts. Confirm the normal owner-security, staff-credential and invitation tables are ready, and configure the existing trusted HTTPS origin and invitation email provider. Runtime requests do not create tables or run migrations.

Behavior tests use in-memory SQLite as a transactional SQL fixture with narrow PostgreSQL syntax adaptation, mocked mail delivery and the actual validation/authentication/transaction code. They cover normalization, long email labels, Limited defaults, strict input, replay and concurrent requests, existing/reserved email conflicts, actor ownership, audit/schema rollback, uncertain commit recovery, rejected/unconfigured/unknown mail, grant/session revocation, intervening credentials/invitations, completed setup evidence, HTTP boundaries, exact direct-command binding and absence of model-selected recipient/grant arguments. They do not establish real email delivery or apply production schema.
