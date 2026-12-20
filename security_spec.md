# MEMI TV Firestore Security Specification

## Phase 0 Invariants
1. **Default Deny**: Catch-all rule denies all reads and writes unless explicitly matched below.
2. **Verified Admin Gate**: `isAdmin()` requires `request.auth != null` AND either:
   - `request.auth.token.email == 'ahmed.aak.1995@gmail.com'` AND `request.auth.token.email_verified == true`, OR
   - `exists(/databases/$(database)/documents/admins/$(request.auth.uid))`.
3. **Zero Secrets in Firestore**:
   - `/config/public` explicitly forbids keys `xApiKey`, `password`, `passwordHash`, `passwordSalt`, `token`.
   - `/config/admin` stores only `xApiKeyHint` (masked), never the raw key.
4. **Public Read Scope**:
   - Only `/config/public` (get), `/channelOverrides`, `/customChannels`, `/extraServers`, `/beinStatus`, and `/test/connection` (get) are readable without sign-in so the broadcast UI hydrates seamlessly.
   - `/config/admin` and `/admins/{uid}` are strictly admin-only.
5. **Owner Isolation**:
   - `/users/{userId}/favorites/{channelId}` requires `request.auth.uid == userId` AND `userId` field equals `request.auth.uid` on both read/list and write.
6. **Input & Bounds Validation**:
   - Document IDs restricted by `^[a-zA-Z0-9._-]{1,120}$`.
   - Strict `hasAll`, `hasOnly`, string `.size()`, numeric ranges, and array `.size()` caps on every write.
   - `updatedAt` / `addedAt` must be ISO strings or server timestamps bounded properly.

## Dirty Dozen Attack Checks
1. Unauthenticated write to `/config/public` -> DENIED.
2. Non-admin authenticated user writing `/config/public` or `/channelOverrides/*` -> DENIED.
3. Unverified email matching admin email writing `/config/admin` -> DENIED.
4. Admin writing `xApiKey` into `/config/public` -> DENIED.
5. User A reading or writing `/users/{userB}/favorites/*` -> DENIED.
6. User A creating favorite with spoofed `userId: userB` -> DENIED.
7. Client writing to `/admins/{uid}` -> DENIED.
8. Oversized `siteName` (> 60 chars) or `servers` (> 16 items) -> DENIED.
9. Extra unknown field injected into `/channelOverrides/*` -> DENIED.
10. Anonymous `list` on `/config` -> DENIED.
11. Anonymous `get` on `/config/admin` -> DENIED.
12. Invalid `channelId` containing forbidden path characters -> DENIED.
