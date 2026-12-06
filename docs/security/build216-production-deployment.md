# Build 216 production deployment — December 5, 2026 CST

Source 227b350aca34186b5d6b3e9669306c0116d17ec6. Both exact combined package workflows passed (47612186592 and 47612186579). Downloaded validated artifact 15971861865, verified ZIP SHA-256 01afdb5e6d8ebbd9bd8a51a4960eaffa88ed15f1459a1632e8294cde49128c4c. SQL SHA-256 e7a9a47b4039bd73803b992345f3fe162b3b77a075380b3d3f3eccaa59b6a733; Git blob 03cd4b07bf75ae0d07cd19311a8212856e9f1625. Reconstructed exact source and verified blob identity before successful production apply. CI migration identity 20261206051727; actual hosted ledger identity 20261206052020_communication_build216_reporting, tracked here byte-identically.

Production preflight matched previous audit fingerprint, pause true, all five legacy controls disabled/disarmed, zero unresolved guards, four prior audit events and one App Owner push opt-out. Earlier daily backup evidence verified during Build 215 on Dec 5; not a fresh backup query or restore test. Production changes: audit label enrichment, read-only report/queue, append-only owner investigation ledger. No Edge Function deployment necessary; no message sending, automatic purge, consent change, pause change or guard release.

Postdeployment: 24/24 private communication tables RLS enabled, no direct grants to anon/authenticated/service_role, 15 existing guarded delivery RPCs, four owner MFA RPCs with intended ACLs, private helper not callable by client roles, immutable trigger enabled, zero review records, four audit events, zero unresolved guards, all delivery controls remain disabled/disarmed, owner push opt-out preserved. Production read-only negative tests denied audit, report, queue, review and direct table access without owner session. Real local Auth verified actual positive and negative owner paths; physical owner session still pending.

Security advisor: 115 authenticated SECURITY DEFINER function warnings compared with 112 before (three added owner RPCs). No claim that all warnings are resolved. New functions use existing live owner session check and explicit grants; review does not modify provider status or release a guard.

Native project and Codemagic both updated to build 216, marketing version 0.3.1. Final exact production migration CI rerun required before Codemagic. Keep main at Build 215 until device verification. No App Store publication.

Retention threshold is a proposed 365-day review only; no deletion authorization. Full provider-backed resolution remains future work. Current names are mutable profile labels, not historical identity proof.
