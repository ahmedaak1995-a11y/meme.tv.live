# Security Spec — MEMI TV Firestore

## 1. Access Control Model
- **Admin identity (`isAdmin()`)**:
  - `request.auth != null && (exists(/databases/$(database)/documents/admins/$(request.auth.uid)) || (request.auth.token.email == 'ahmed.aak.1995@gmail.com' && request.auth.token.email_verified == true))`
- **Owner identity (`isOwner(userId)`)**:
  - `request.auth != null && request.auth.uid == userId`
- **Global deny catch-all**: `match /{document=**} { allow read, write: if false; }`

## 2. Collection Rules & Data Invariants
1. `/siteConfig/{configId}` (only `configId == 'main'`):
   - **Read**: `allow get: if configId == 'main'; allow list: if false;` (Zero PII/secrets stored here: only public branding, template, watermark settings, curation lists, and playback defaults).
   - **Write (create/update)**: `isAdmin()`, strict field allowlist via `hasOnly(...)`, bounded strings (never base64 images > 512 chars on URL fields), numeric ranges (`watermarkOpacity` in `[0.15, 1]`, `watermarkX`/`watermarkY` in `[4, 96]`, `watermarkScale` in `[0.5, 2.2]`, `watermarkVisibleSec` in `[1, 300]`, `watermarkHiddenSec` in `[0, 600]`, `watermarkInitialDelaySec` in `[0, 300]`, `watermarkRepeatCount` in `[0, 50]`), valid enums for `siteTemplate`, `accentPreset`, `watermarkPosition`, `watermarkSize`, `watermarkAnimation`, `watermarkDisplayMode`, `watermarkTransition`.
   - **Delete**: `false`.
2. `/customChannels/{channelId}`:
   - **Read**: `allow get, list: if true;` (non-PII public channel catalog).
   - **Write**: `isAdmin()`, valid ID regex `^[a-zA-Z0-9_-]{3,80}$`, bounded `name` (`1..80`), `topicId` (`1..80`), `type` in `['tv', 'radio']`, `servers` list size `1..20`.
3. `/userFavorites/{userId}/channels/{channelId}`:
   - **Read/Write**: `isOwner(userId)` only (no cross-user reads or enumeration). Bounded `channelId`, `name` (`1..120`), `topicId` (`<= 80`), `type` in `['tv', 'radio']`, `logoUrl` (`<= 512`).
4. `/admins/{uid}`:
   - **Read**: `isOwner(uid)` only.
   - **Write**: `false` (provisioned via Firebase Console / Admin only).
5. `/test/{docId}`:
   - **Read**: `allow get: if docId == 'connection';` (connectivity probe only, zero PII).
   - **Write**: `false`.

## 3. Dirty Dozen Adversarial Checks
1. Unauthenticated write to `/siteConfig/main` -> DENIED.
2. Authenticated non-admin write to `/siteConfig/main` -> DENIED.
3. Authenticated user with unverified email spoofing admin email -> DENIED (`email_verified == true` enforced).
4. Admin writing oversized base64 `data:image/png;base64,...` into `watermarkUrl` -> DENIED (`watermarkUrl.size() <= 512` and must start with `/` or `http://` or `https://`).
5. Admin injecting unexpected field `isSuperUser: true` into `/siteConfig/main` -> DENIED (`keys().hasOnly(...)`).
6. Cross-user read/list of `/userFavorites/{otherUid}/channels` -> DENIED.
7. Cross-user write/delete of `/userFavorites/{otherUid}/channels/{ch}` -> DENIED.
8. Client write to `/admins/{selfUid}` attempting self-promotion -> DENIED.
9. Invalid `watermarkDisplayMode` or negative `watermarkVisibleSec` -> DENIED.
10. Invalid `watermarkX = 200` or `watermarkOpacity = 9` -> DENIED.
11. Listing `/siteConfig` collection -> DENIED (`allow list: if false`).
12. Accessing unknown collection `/secrets/foo` -> DENIED by global catch-all.
