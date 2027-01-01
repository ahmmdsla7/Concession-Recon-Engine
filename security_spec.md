# Security Specification — Concession Recon Engine

## 1. Data Invariants
1. **Strict Owner Isolation**: Every branch ledger, stats chunk, and upload log lives under `/users/{userId}/...` where `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Master Parent Sync**: Subcollection docs (`statsChunks`, `uploadLogs`) require parent `/users/{userId}/branches/{branchId}` to exist with matching `ownerId`.
3. **Zero PII Stored**: No email addresses, phone numbers, or addresses are written to Firestore documents.
4. **Immutable Ownership & Creation Time**: `ownerId`, `branchCode`, `createdAt`, `monthKey`, `chunkIndex`, and `batchId` cannot be mutated after creation.
5. **Bounded Arrays & Strict Types**: `entries` in `statsChunks` is strictly capped at `<= 400` items with string-type validation on index 0; all string fields carry explicit `.size()` guards.
6. **Terminal State Lock on Undo**: An `uploadLog` with `status == 'undone'` cannot be mutated back to `'active'` or altered further.
7. **Server Timestamps Only**: `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
8. **Zero Shadow Fields**: `hasAll` + `hasOnly` enforced on create; `affectedKeys().hasOnly(...)` enforced on every update action branch.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/uid1/branches/QCA4`.
2. Verified user `uid2` creating `/users/uid1/branches/QCA4` (cross-user write).
3. Unverified email user (`email_verified: false`) writing `/users/uid1/branches/QCA4`.
4. Shadow field injection on branch create (`{ ..., isAdmin: true }`).
5. Spoofed `ownerId` inside `statsChunks` (`ownerId: "uid2"` under `/users/uid1`).
6. Oversized document ID (`branchId` > 128 chars or containing spaces/slashes).
7. Unbounded `entries` array (`entries.size() == 401`) in `statsChunks`.
8. Type poisoning in `entries` (`entries: [12345]`).
9. Client-forged `createdAt` timestamp on `uploadLogs` create.
10. Updating immutable `branchCode` or `ownerId` on an existing `BranchLedger`.
11. Reactivating an already `undone` `uploadLog` (`status: 'undone' -> 'active'`).
12. Creating an orphan `statsChunk` when parent `/users/{userId}/branches/{branchId}` does not exist.
