# A-14 verified receipt and security result — December 11, 2026 Central

**A-14 PASS for the defined privileged-role/MFA scenario, including final
cleanup.** All 30 original cases and the independent post-run inventory passed.
The [final closure record](A14-CLOSURE-2026-12-11.md) independently confirms both
users and all 21 checked resource counts zero, plus removal of the A-14 secret.
It supersedes the earlier cleanup-pending operator decision without changing
the original receipt.

The [one approved Run 16](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48916192693)
used source `68f53184f130a122d7ffdceb47a8a69cf4f00c21`, attempt 1, on
`codex/staging-v2-security`, targeting only Staging V2 `axlfbhiedcrefyffmfvs`.
The original receipt-verification follow-up performed offline evidence validation
only. No additional workflow, database mutation, production, billing, checkout or credential change
was performed during that verification. A later explicitly approved
[application-fixture cleanup](A14-CLEANUP-APPLIED-2026-12-11.md) removed seven
staging rows and independently confirmed that both Auth accounts/profiles and
MFA resources remained intact. It did not change the original receipt.

## Original evidence independently verified

The owner supplied the original ZIP after the browser download failed. Its
independently calculated SHA-256 matches freshly retrieved GitHub metadata for
artifact `16591301076`:

| Evidence | Verified value |
| --- | --- |
| ZIP | `staging-a14-boundaries-48916192693-1.zip`, 825 bytes |
| ZIP SHA-256 | `1283b059af98f99530e38221aa096b5896b390cbb532242d0ea721a8b2607ba5` |
| Archive | Exactly one unencrypted, non-symlink `receipt.json`; entry path and size bounds checked |
| Receipt | 5,349 bytes, preserved [byte for byte](STAGING-A14-RUN-48916192693/receipt.json) |
| Receipt SHA-256 | `ca2a29b2ecc4ef3538e418a9451a9888f6f229093f5aa1bfeae92d46b8cb4451` |
| Receipt time | `2026-12-12T01:58:34.496Z`, within the verified run window |
| Review time | `2026-12-12T02:22:27.294405Z` (December 11, 8:22 p.m. Central) |

The unchanged approved checker executed offline on Node 22.24.0 and exited 0:

```sh
npx --offline --package=node@22 node scripts/check-staging-a14-receipt.mjs receipt.json 48916192693 68f53184f130a122d7ffdceb47a8a69cf4f00c21
```

It required all 30 distinct expected case names, exact success booleans, specific
HTTP/provider classifications, fixed schema/fields, staging project, source SHA,
run ID and attempt. Independent inspection also checked the timestamp and found
no credential, JWT, private account UUID or email data. No original receipt
value or qualification flag was rewritten.

The checker deliberately returns `fullA14Qualified: false` and
`independentInventoryRequired: true`: it validates client evidence without
pretending to perform an operator inventory or cleanup. The separate
[qualification JSON](A14-RUN16-QUALIFICATION.json) combined this evidence with
the completed independent inventory while cleanup was pending. That historical
snapshot remains unchanged; the [final decision](A14-CLOSURE-2026-12-11.json)
adds verified cleanup and qualifies the defined A-14 scenario. The
[pre-upload review](A14-RUN16-REVIEW.json) also remains unchanged.

## Case results and independent confirmation

| Boundary | Verified result |
| --- | --- |
| Ordinary applicant, AAL1 and genuine AAL2, list/review | Four HTTP 403 / `app_owner_required` denials |
| Registered reviewer AAL1, before/after genuine MFA, list/review | Four HTTP 403 / `mfa_required` denials; original AAL1 retained |
| Identities and MFA | Genuine password-issued AAL1 and real verified TOTP/AAL2; expected server-owned roles |
| Reviewer AAL2 list | Only the other applicant's pending request; own request omitted |
| Self-approval; independent false and null checks | Three HTTP 200 responses with boolean false; no approval |
| Subscription status | Disabled and checkout false for both users at both assurance levels |
| Requests and sign-out | Both stayed pending; both local sign-outs returned HTTP 204 |

The receipt has **20 HTTP 200, eight HTTP 403 and two HTTP 204 cases**: 30 passed,
zero failed. Run 16's offline job separately passed **88 tests** (54 expiry and
34 A-14), with zero failures or skips. The prepared source's **168 unique local
passes**, successful typecheck and seven existing lint warnings retain their
original scope; application tests were not repeated for this evidence update.

The independent inventory at `2026-12-12T01:58:44.301637Z` found two verified TOTP
factors and two pending requests with null reviewer/time; zero sessions,
unrevoked refresh tokens, review audits, eligibility rows or family seats; and
all four release controls false. The [prior review](A14-RUN16-REVIEW.md) preserves
the exact inventory, provider audit and prelaunch exception. This historical
inventory was compared with the receipt, not recaptured as a fresh cleanup check.

## Scope and remaining closure

The required A-14 negative authorization behavior is verified. Positive eligibility
approval, complete Stage A, native-device behavior, Apple purchases and production
readiness remain outside this result. Retired-project passes do not transfer to V2.

The [earlier boundary record](A03-A14-BOUNDARY-2026-12-11.md) and hosted packet's
cleanup/exit procedure require reconciliation of disposable users, factors,
privileged fixtures and credentials before complete operational closure. This is
now verified: the final operator record sets `a14NegativeBoundariesQualified`,
`fullA14Qualified` for the defined scenario, and `cleanupVerified` true.
`fullStageAQualified` and `productionReleaseReady` remain false. The original
runner receipt and historical operator snapshots retain their as-of flags.

The [approved seven-row application cleanup](A14-CLEANUP-APPLIED-2026-12-11.md)
is complete, including fresh preconditions and independent post-commit
verification. The owner then removed the two A-14 Auth accounts and
`SOLAPATH_STAGING_A14_CONFIG`. [Independent final verification](A14-CLOSURE-2026-12-11.md)
confirmed both absent, all 21 checked resource counts zero, all four controls
disabled, and the staging project and separate Auth/MFA secret preserved.
No further A-14 cleanup or workflow is required.

A-03 awaits Supabase's expiration-specific Edge diagnostic from the
[submitted inquiry](A03-EDGE-DIAGNOSTIC-INQUIRY.md). Full Stage A and the
Apple/membership release gates remain open. No new workflow is authorized or
needed to validate the uploaded receipt.
