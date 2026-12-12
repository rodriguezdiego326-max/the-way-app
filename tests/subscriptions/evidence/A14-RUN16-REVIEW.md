# A-14 Run 16 review — December 11, 2026 Central

**Later evidence resolution:** The uploaded ZIP matched GitHub's digest and all
30 receipt cases passed the strict checker. The [qualification record](A14-RUN16-QUALIFICATION.md)
establishes PASS for A-14 negative role/MFA behavior, with cleanup still pending.
The pre-upload observations below and their JSON snapshot remain historical.

**At the initial review:** the run reported 30/30 cases passed and the independent
inventory passed. Qualification was blocked pending original-receipt validation.

The owner approved one run at `68f5318`. That approval was consumed by
[Run 16, attempt 1](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48916192693),
using exact source `68f53184f130a122d7ffdceb47a8a69cf4f00c21` on
`codex/staging-v2-security`. It ran December 11, 7:57:56–7:58:39 p.m. Central
(`2026-12-12T01:57:56Z`–`01:58:39Z`). A-14 was enabled; expiration qualification
was disabled and its job was skipped. No retry, merge, production change, billing
change, checkout or release was performed. Another run is not authorized.

## Verified results and their limits

| Evidence | Observed result |
| --- | --- |
| Live A-14 job | `client_checks_passed_pending_inventory`; 30 cases, 30 passed |
| Workflow offline guards | 54 expired-bearer tests + 34 A-14 tests = 88 passed; 0 failed, skipped or cancelled |
| Prior local validation of approved source | 168 unique tests passed; typecheck passed; lint 0 errors and 7 existing warnings |
| Independent staging inventory | All expected post-run counts and fixture checks passed |
| Provider aggregate logs | Expected staging routes and statuses; two password grants, zero observed refresh grants |
| Receipt download, independent ZIP hash and strict receipt checker | Unavailable; not counted as passed |

The live job's summary is independently visible in the
[A-14 job log](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48916192693/job/150443734651).
The approved source requires genuine password-issued AAL1, real TOTP verification
to AAL2, non-owner denials, registered-owner AAL1 denials before and after MFA,
the AAL2 pending-list positive control, self-approval rejection and independent
false/null-check rejection, unchanged pending requests and local sign-out. Its
30/30 summary establishes that the runner reported those assertions passed; the
individual persisted receipt rows have not yet been independently inspected.

The [machine-readable review](A14-RUN16-REVIEW.json) records actual observations,
all qualification flags and the remaining artifact blocker. The earlier
[prepared evidence](A14-PREPARED-2026-12-11.md) retains local test details. No
application code changed during this evidence review, so typecheck and lint were
not repeated for documentation-only changes.

## Independent database and provider checks

The reviewed [inventory SQL](../staging-a14-inventory.sql) executed through the
trusted operator connector against **Staging V2 `axlfbhiedcrefyffmfvs` only** at
`2026-12-12T01:58:44.301637Z`. It found:

- Two active, confirmed users; one private profile, household and owned membership
  each; no applicant registry row; one active reviewer `APP_OWNER` row.
- Two verified TOTP factors, one per user, and two own pending requests. Both
  requests still have null reviewer and review timestamp.
- Zero sessions, **zero unrevoked refresh tokens**, zero review audit rows, zero
  eligibility rows and zero family seats. This does not claim all historical
  revoked refresh-token records were deleted.
- Billing, purchase binding, grace and feature enforcement all remain false.

The [allowlisted provider audit SQL](A14-RUN16-PROVIDER-AUDIT.sql) covered
`01:57:56Z`–`01:58:45Z`. It found 42 gateway requests, four subscription Edge
requests (HTTP 200), two password token grants (HTTP 200), and eight PostgreSQL
`42501` denials. All gateway routes matched the approved operations; no refresh
grant or unexpected route appeared. Additional Auth service events corroborated
two password grants. Auth events overlap gateway requests and are not additional
independent network calls. Provider response bodies, identities and credentials
were not selected or retained.

The reviewed runner permits 38 client requests. Eight additional gateway calls
are consistent with the unchanged Edge function's four Auth identity checks and
four internal active-session bridge checks. Those internal server operations
must not be described as client privileged API requests or as absent. These
staging aggregates are not a global production-traffic audit.

## Prelaunch baseline exception

The [prelaunch snapshot](A14-PRELAUNCH-2026-12-11.json) records one applicant AAL1
session left by the earlier, separately authorized
[Auth/MFA run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48915066791).
That run failed before creating factors or review requests. Its artifact was
not retrievable, so this review does not identify its precise failing case.

The remaining A-14 prerequisites matched the approved runner: no factors, owned
not-requested memberships, the expected server registry roles and disabled
release controls. Supabase Auth's reviewed MFA implementation invalidates prior
lower-AAL non-OAuth sessions on verification. No runner assertion was changed,
no Auth table was edited, and no account was banned or deleted to proceed.
The required independent post-run zero-session and zero-unrevoked-refresh-token
checks passed, including removal of that pre-existing lower-AAL session. The
prelaunch record remains an as-of snapshot with `workflowDispatched: false`.

## Artifact blocker and next action

GitHub reports this [sanitized artifact](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48916192693/artifacts/16591301076):

- Name: `staging-a14-boundaries-48916192693-1`; artifact ID `16591301076`.
- ZIP size: 825 bytes. Expires December 18, 7:58 p.m. Central
  (`2026-12-19T01:58:34Z`).
- Reported SHA-256: `1283b059af98f99530e38221aa096b5896b390cbb532242d0ea721a8b2607ba5`.

The supported browser download did not return a completed file. Its resulting
error page could not be observed because the browser disallowed the URL protocol.
No bypass was attempted. The GitHub connector supplies metadata and job logs but
does not support binary ZIP retrieval. Therefore the reported digest is not an
independent hash of downloaded bytes, and receipt sanitization is not yet verified
against the actual artifact.

Download the existing sanitized ZIP and provide it for inspection; **do not run
the workflow again**. Verify the ZIP digest, inspect its entries safely, then run:

```sh
node scripts/check-staging-a14-receipt.mjs receipt.json 48916192693 68f53184f130a122d7ffdceb47a8a69cf4f00c21
```

Only a passing original receipt together with the source and independent inventory
can close this A-14 negative-boundary qualification. Do not create a replacement
receipt from the summary or infer the artifact's contents from expected values.

## Remaining gates and cleanup

A-03 remains blocked awaiting Supabase's expiration-specific Edge diagnostic from
[the submitted inquiry](A03-EDGE-DIAGNOSTIC-INQUIRY.md). Full current-V2 Stage A,
physical-device/native staging checks, Apple StoreKit recovery and membership
release readiness remain separate gates. No production release is qualified.

The two current A-14 users, their factors and synthetic fixtures, the reviewer
registry entry, and `SOLAPATH_STAGING_A14_CONFIG` remain owner-controlled cleanup
items after evidence preservation. No deletion was performed or implied. Follow
the scoped cleanup sequence in the [runbook](../STAGING-A14-SETUP.md); do not delete
the staging project. A separate `SOLAPATH_STAGING_AUTH_CONFIG` was observed from
the preceding Auth work and was not altered by this run.

GitHub also reported two pinned-action Node 20 deprecation warnings, with action
execution forced to Node 24; the test runtime remained Node 22. Review pinned
action upgrades separately. They did not fail this run and the approved workflow
source was left unchanged.
