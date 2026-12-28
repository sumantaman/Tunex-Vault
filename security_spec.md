# Security Specification — Tunex Vault

## Data Invariants
1. Every `users/{uid}` document belongs exclusively to `uid` and cannot self-promote to `admin` except the verified bootstrap admin (`sabinsachin8@gmail.com`).
2. User PII (`email`) is isolated in `users/{uid}/private/info` and readable only by the owner or a verified administrator.
3. All `orders/{orderId}` and `deposits/{depositId}` documents enforce `ownerId == request.auth.uid` on create and query (`allow list`).
4. Orders reaching terminal status (`done`, `failed`) and deposits leaving `pending` are locked against further non-admin mutations.
5. `platformSettings/config` is readable for storefront rendering and writable only by verified admins.
6. `activityLogs` are append-only by verified users (`actorId == request.auth.uid`) and readable only by verified admins.
7. Server timestamps (`request.time`) are enforced on every `createdAt` and `updatedAt`.

## Dirty Dozen Rejection Matrix
1. Self-promotion on user create (`role: 'admin'` by non-bootstrap user) -> DENIED
2. Unverified admin email spoof (`email: 'sabinsachin8@gmail.com', email_verified: false`) -> DENIED
3. Cross-user PII read (`GET /users/{otherUid}/private/info`) -> DENIED
4. Shadow field injection (`extraAdminFlag: true` on `orders`) -> DENIED
5. Client-forged `createdAt` timestamp -> DENIED
6. Owner reassignment (`ownerId: otherUid` on `orders` update) -> DENIED
7. Unscoped list query on `orders` by non-admin -> DENIED
8. Non-admin mutation of `platformSettings/config` -> DENIED
9. Non-admin read of `activityLogs` -> DENIED
10. Non-admin edit of a `done` order -> DENIED
11. Deposit creation with `amountUsdt: 0.1` (< 1 USDT minimum) -> DENIED
12. Activity log overwrite or deletion -> DENIED
