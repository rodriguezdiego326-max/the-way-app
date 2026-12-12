# A-14 regression integration and current fixture readiness

The next development step is integrated: the newer staging-branch authorization tests and conservative gateway classifier are now applied to the release-integration source without replacing its verified Apple sandbox fixes or completed Run 15 cleanup evidence. **Live A-14 qualification remains incomplete.**

## Source and behavior

Integration base: `936e282f95b5a86fec1f96a7d13999282ee244c3`. Reviewed source: `737b0b557d074548f2b4c170c239c65ed3146b34` on `codex/staging-v2-security`.

Four files were selectively integrated: `scripts/expired-bearer-evidence.mjs`, its direct and runner regression tests, and `tests/subscriptions/release-host-integration.test.mjs`. The runner test references the existing original receipt under `STAGING-EXPIRY-RUN-48897827768/receipt.json` instead of duplicating the same artifact under another filename. Its bytes and blocked outcome are unchanged.

The classifier labels five known gateway denial categories while keeping them failed. A generic gateway rejection header combined with an expiration-specific body now returns `inconsistent_response`; contradictory evidence cannot qualify. Unknown headers remain discarded and fixed gateway codes are retained only on failed Edge rows. The successful receipt serialization and original Run 15 result remain unchanged.

The database tests now load the actual pinned owner registry and MFA guard definitions instead of an imitation that combined distinct owner/MFA errors. They exercise ordinary users, inactive owners, non-owner administrators, owner AAL1, exact AAL2 requirements, metadata and authentication-method spoofing, missing/mismatched/expired/deleted/banned sessions, self-review, independent-check false/null, protected-table denial and anonymous/service-role RPC denial. Denials must preserve request, eligibility and audit snapshots. Synthetic SQL claims are offline fixtures, not evidence of genuine Auth or MFA.

## Executed validation

```sh
npx --offline --package=node@22 node --test --test-reporter=spec --test-concurrency=1 scripts/test-staging-expired-token-ci.mjs tests/subscriptions/release-host-integration.test.mjs
```

**68 tests passed, 0 failed, 0 skipped, 0 cancelled**: 54 expiry/receipt checks and 14 source-backed database tests, on Node 22.24.0. `git diff --check` passed. A scoped comparison to the integration base confirms no changes to Supabase functions, hosted Apple receiver sources, release-host SQL, workflow definitions or Codemagic configuration. No deployment or workflow was started. The earlier Apple deployment and notification-delivery evidence remains separate and intact.

## Current live state, distinct from the completed cleanup

Read-only Staging V2 inspection at `2026-12-12T01:25:18.628068Z` found **two newly created Auth users**, zero sessions, zero MFA factors, zero profiles, zero App Owner registry rows, and billing release false. A subsequent narrow inspection matched exactly the intended applicant and independent reviewer aliases; both are email-confirmed and have a configured password. Neither had signed in. Password values were not retrieved, and configured-password presence does not establish password strength or successful authentication.

The applicant was created at `2026-12-12T01:11:32.40621Z`; the reviewer at `2026-12-12T01:24:15.55083Z`. These are the new A-14 fixtures established after the [completed Run 15 cleanup](STAGING-EXPIRY-RUN-48897827768/README.md), not leftover Run 15 resources. No account, factor, role or credential was changed in this integration step. Do not reuse the retired expiry secret or delete the new fixtures as part of old cleanup.

The [isolated A-14 readiness report](https://github.com/rodriguezdiego326-max/the-way-app/blob/737b0b557d074548f2b4c170c239c65ed3146b34/tests/subscriptions/evidence/A14-READINESS-2026-12-11.md) retains the earlier function/ACL inspection and its original zero-user snapshot. Its current-inventory wording is historical as of that inspection and is superseded by the timestamped two-user observation above. Its pending-secret-cleanup wording is superseded by the independently verified cleanup record on this branch.

## Supabase inquiry and remaining gates

Supabase's acknowledgment email confirms ticket **SU-592932**, subject **Expiration-specific diagnostic for Edge gateway JWT rejection**, at `2026-12-12T01:03:21Z`. The latest matching email found was this acknowledgment, not an expiration-specific diagnostic answer. The [submitted inquiry record](https://github.com/rodriguezdiego326-max/the-way-app/blob/737b0b557d074548f2b4c170c239c65ed3146b34/tests/subscriptions/evidence/A03-EDGE-DIAGNOSTIC-INQUIRY.md) preserves the authorized payload. No additional message or support access was sent or granted here.

A-03 remains blocked at four of five Run 15 assertions. A-14 next requires a reviewed live execution path with private credential delivery, genuine applicant/reviewer sign-in and TOTP verification, guarded staging-only profile/role/household fixtures, and independently captured denials. Account creation and these offline tests do not satisfy that gate. The original single-workflow authorization is consumed; this integration does not launch or authorize another workflow. Production checkout, production entitlements and real Apple purchases remain outside this step.
