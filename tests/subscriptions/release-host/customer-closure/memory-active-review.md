# Session-aware Memory retrieval — candidate only

Memory retrieval formerly checked the profile twice but did not explicitly revalidate the Auth session. Permissive profile policies may combine with OR. This is a source-level risk; no actual unauthorized disclosure was observed.

The paired route checks the no-argument caller-only Boolean RPC before reading records and again immediately before releasing evidence. No fallback on errors or missing RPC; no service credential, caller-supplied owner, or quota mutation. The RPC combines current consent/profile and session/closure checks in a single stable statement. The original user-scoped queries remain in place. This does not claim that a state change after the final check and before HTTP delivery is impossible.

Install only with the reviewed session closure bridge and matching handler on the designated qualification host. Do not install on production or substitute a partial rollout. Before promotion verify the private schema ACL, bridge identity, function ownership, explicit grants, current consent version, and closure/session results. If an RPC or route is missing or mismatched the new handler denies evidence; keep Memory inaccessible until the pair is verified. Rollback must keep the route gated rather than restore an unqualified check. New SQL is deliberately outside migrations.

The rehearsal generator prints a rollback-only synthetic SQL script; it never connects to a database. It requires the expected schema/bridge and refuses already-installed candidate routines or unexpected fixture triggers. Do not execute it against production. Direct role/claim simulation is not a signed JWT or hosted HTTP qualification.

The disposable local Auth harness checks expired actual test sessions while profile consent remains set. It also tests healthy peer sessions and restores the synthetic deadline in a finally block. The offline handler tests cover fail-closed RPC responses before and after reads. No production data or service is required.
