# Combined v8 export qualification

## Combined v8 hosted export — qualified

December 13, 2026, 6:59 a.m. Central. [Run 118](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49112457728), attempt 1 at source 6d9b09496b98ccc17c3353b0ba87368e0f13f7e7, passed 24 offline groups and all 19 genuine-client checks. A/B/C full exports matched all 70 categories / 523 allowed fields, including exact preference rows and all prior v7 records. Expected v7 records were bound to the installed fixture digest before credentials were used. Anonymous/foreign-argument denial, Auth identity acceptance, local sign-out and same-revoked-bearer denial passed.

The downloaded artifact 16675632157 was SHA-256 verified (4c8adda7889cb69b9479e1aef27e85665d8cfca71ac733ea890f1feb556cba20). The receipt is preserved unchanged in combined-hosted-receipt.json. Its postcheck-pending status reflects when the client completed; the separate independent SQL check passed at 2026-12-13T12:59:52.211334Z with zero sessions/refresh-token rows, exact four preference rows and unchanged retained state across 56 tables and 51 functions.

This verifies the actual combined TypeScript collector through the constrained hosted test client. It does not yet establish the signed app package or physical-iPhone behavior of v8. The existing v7 signing gate remains intact. Build 312 and production remain unchanged. No schema changes, seed writes, purchases or outbound communications were performed in this milestone.

Next: bind the native staging packaging process to this qualified v8 source, run native compilation and delivery/cache checks, then distribute the new owner-only staging build for focused iPhone verification. Broader A-17 coverage, retention decisions and release readiness remain open.

