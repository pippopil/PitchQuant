# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A `UserPreferences` document at `/users/{userId}` can only be read, created, updated, or deleted by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and `ownerId` must equal `userId`.
2. A `SavedPick` document at `/users/{userId}/picks/{pickId}` requires the parent `/users/{userId}` document to exist with `ownerId == request.auth.uid` (Master Gate), must validate all field types/bounds, and cannot transition out of a terminal outcome (`won`, `lost`, `void`) once settled.
3. A `SignalAlert` document at `/users/{userId}/alerts/{alertId}` requires the parent `/users/{userId}` document to exist with `ownerId == request.auth.uid`, validates bounds/types, and enforces server timestamps (`createdAt == request.time`, `updatedAt == request.time`).
4. `ownerId`, `matchId`, and `createdAt` are immutable after creation.
5. No shadow fields or oversized strings (`> 120` chars) are permitted in any document.
6. Document IDs (`userId`, `pickId`, `alertId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on User Create**: Creating `/users/alice` while authenticated as `bob` (`ownerId: "alice"`).
2. **Owner Hijack in Payload**: Creating `/users/bob` with `ownerId: "alice"`.
3. **Unverified Email Bypass**: Attempting write when `request.auth.token.email_verified == false`.
4. **Shadow Field Injection**: Creating `/users/bob` with extra field `isAdmin: true`.
5. **Orphan Subcollection Write**: Creating `/users/bob/picks/p1` before `/users/bob` parent exists.
6. **Cross-User Subcollection Read/List**: Listing `/users/alice/picks` while authenticated as `bob`.
7. **Timestamp Forgery on Create**: Creating a pick with client-supplied `createdAt` instead of `request.time`.
8. **Immutable Field Tampering**: Updating `pick.matchId` or `pick.ownerId` or `pick.createdAt`.
9. **Terminal State Mutation**: Updating a `SavedPick` whose existing `status` is `'won'` back to `'active'`.
10. **ID Poisoning**: Creating `/users/bob/picks/bad$id!with*spaces` or a 300-char ID.
11. **Value Poisoning (Out-of-Range / Wrong Type)**: Setting `modelProbability: 150` or `valueThreshold: "hacked"` or `matchLabel` > 120 chars.
12. **Blanket Collection Scraping**: Attempting `get` or `list` on `/users` root or `/users/alice/alerts` as `bob`.
