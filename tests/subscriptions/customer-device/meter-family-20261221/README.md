# Staging V2 Ask metering and paid Family qualification — 2026-12-21

## Evidence and safety scope
The actual PostgreSQL qualification returned 74/74 assertions. It used five freshly generated SQL-only synthetic accounts, simulated JWT claims/sessions, two fixture households and two reserved-prefix synthetic subscription observation identifiers. It did not authenticate those users through Auth, verify an Apple receipt or invoke a model. The inner deliberately raised QA001 and explicit outer ROLLBACK restored every tested row and transient configuration change; qualified flags were visible only inside that uncommitted transaction, never to customers. Independent readback matched all 12 full-row digests, original Auth/profile and walks fingerprints, no marked fixtures or synthetic observations, no windows and all release/purchase/feature/grace switches off. No production change, provider cost or build.

The first harness attempt confirmed review records existed but were created after the fixed DO statement timestamp. To simulate a subsequent statement, the final harness adjusted only the two synthetic verification timestamps, inside the rollback, after validating their audit records. This does not prove a real sequential signed RPC interaction. The second attempt correctly denied a missing seat but returned SQL NULL rather than literal FALSE; the final harness treats both as denied. Both earlier attempts rolled back and were independently checked. The final 106 accepted uses: five Free, fifty Plus, fifty shared adult, one Family purchaser. The purchaser allowance starts at 50, but its full boundary was not exercised here. Caps remain provisional.

## Actual candidate Ask HTTP boundary, isolated no-egress
The 21 baseline checks passed using the exact four pinned Git blobs and Node 24 experimental TypeScript transform. Mock Auth/REST/provider and deny-all global fetch; no provider request left the harness. One additional test reproduced a current candidate gap: 'What does Romans 8:28 mean right now?' bypasses reservation while reaching the mock paid model. Thus the 22/22 baseline runner includes one confirmed defect, not 22 release passes.

The narrow review-only patch keeps the original safety routing, without interpreting the temporal phrase alone as a paid-provider exemption. A denied reservation for ambiguous urgency switches to existing deterministic local pastoral support; explicit safety keywords still bypass quota and preserve Auth, rate and consent checks. This is not a comprehensive safety classification or bilingual UX redesign. A benign temporal question may receive pastoral fallback at its limit, and existing fallback may be English. Product-review and signed paid customer qualification remain outstanding. All 29 review-candidate checks passed. This patch has not been applied to the candidate branch or deployed. No broader privilege or checkout changes.

Run baseline from a checkout containing the exact pinned source, or point SOLAPATH_TEST_SOURCE to an extracted four-file source directory:
```sh
node --experimental-transform-types --test tests/subscriptions/customer-device/meter-family-20261221/ask-meter-integration.test.mjs
```
Apply safety-meter-review.patch to a disposable exact-source copy, set SOLAPATH_TEST_SOURCE to that copy and SOLAPATH_TEST_SAFETY_METER_CANDIDATE=1, then run the same command. Source Git hashes checked by the harness. The SQL script is evidence; do not run against production, a changed schema, or a nonisolated environment.

## Gate
Review localized safety fallback and customer quota experience, then prepare signed, time-bounded actual customer-route and paid Family seat qualification. Keep public checkout off. A real model/Apple Sandbox run and a signed native build require separately scoped approval or a documented existing budget. No such run initiated here.
