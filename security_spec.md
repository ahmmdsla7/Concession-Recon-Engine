# Security Specification — Phase 1 (Access Control & Shared Branches)

## Core Invariants
1. **Default Deny**: Any unmatched path is denied read and write (`/{document=**}`).
2. **Single Admin**: Only `ahmedsalahfarag62@gmail.com` with verified Google Sign-In (`email_verified == true`) can create, list, update, or delete `/members/{email}` or delete `/branches/{branchId}`.
3. **Member Privacy (PII Isolation)**: A verified user can `get` only their own `/members/{email}` document (matching lowercase `request.auth.token.email`); they cannot list or inspect other members.
4. **Branch-Scoped RBAC**: `/branches/{branchId}` and its subcollections (`statsChunks`, `uploadLogs`, `copyLog`) are readable/writable only by the admin or an active member whose `branches` array explicitly contains `branchId`.
5. **Non-Destructive Legacy Migration**: `/users/{uid}/branches/**` is strictly read-only (`allow write: if false;`) for the owning verified user so original data cannot be modified or deleted during migration.
6. **Terminal Lock on Logs**: `uploadLogs` must be created with `status == 'active'` and can only transition once to `status == 'undone'`.
7. **Safe Copy Guard Undo**: `copyLog` entries may only be deleted by their own `copiedByUid`, or restored directly to their stored `previous` record by their own `copiedByUid`, preventing one user from erasing another teammate's copy history.
8. **Parent Integrity & Bounded Lists**: Subcollection writes require parent `/branches/{branchId}` to exist. `members.branches.size() <= 50`, `statsChunks.entries.size() <= 400`, string fields length-bounded, IDs regex-validated.
9. **Write-Only Device Uploads Inbox**: `/deviceUploads/{uploadId}` accepts strictly validated, immutable, bounded non-sample Concession chunks (`entries.size() <= 400`, no PII, `createdAt == request.time`) from browsers without cloud branch access. Only the verified admin (`ahmedsalahfarag62@gmail.com`) may `get`, `list`, or `delete` these records; `update` is always denied.

## Adversarial / Dirty Dozen Checks
- Unauthenticated read/write to `members`, `branches`, `statsChunks`, `uploadLogs`, `copyLog` → **DENY**.
- Unverified email (`email_verified == false`) matching admin email → **DENY**.
- Active member of `QCA4` reading or writing `branches/QCD5` or `branches/QCD5/copyLog/*` → **DENY**.
- Inactive member (`active == false`) of `QCA4` reading or writing `branches/QCA4` → **DENY**.
- Regular member listing `/members` or reading `/members/other@example.com` → **DENY**.
- Member writing to `/members/{ownEmail}` to self-activate or add branches → **DENY**.
- Re-activating an `undone` uploadLog (`status: 'undone' -> 'active'`) → **DENY**.
- Member deleting or overwriting another member's `copyLog` entry with forged `copiedByUid` → **DENY**.
- Deleting or overwriting legacy `/users/{uid}/branches/...` documents → **DENY**.
- Creating `statsChunks` with `entries.size() > 400` or shadow fields → **DENY**.
- Blanket `list` on `/branches` by non-admin → **DENY**.
- Guest or member reading, listing, updating, or deleting `/deviceUploads` → **DENY**.
- Creating `/deviceUploads` with shadow fields, `entries.size() > 400`, mismatched `entryCount`, invalid `branchCode`, or forged `createdAt` → **DENY**.
