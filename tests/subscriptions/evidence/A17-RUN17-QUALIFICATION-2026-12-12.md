# A-17 bounded hosted client qualification — December 12, 2026 Central

**122/122 bounded genuine client checks PASS. Full A-17 remains BLOCKED.**
This conclusion combines the original sanitized receipt, exact source and run
identity, artifact integrity, independent fixture verification and provider
sign-in/session observations. A green workflow alone was not used as proof.

The user approved exactly one A-17 run at `fb75fa9`. The operator dispatched
[Run 17](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48948331547),
attempt 1, on `codex/staging-v2-security` at the full source commit
`fb75fa9d950e9912d1c5eaff5f8e99be865f8978`. Only Staging V2
`axlfbhiedcrefyffmfvs` was targeted. The A-03 and A-14 live jobs were skipped.
No rerun or second workflow was requested.

## Verified evidence

| Evidence | Result |
| --- | --- |
| Controlled run | Created `2026-12-12T07:42:05Z`; complete at the `07:43:09Z` GitHub observation; attempt 1 and exact reviewed source |
| Genuine client execution | `07:42:52.982Z`–`07:43:05.534Z` (1:42–1:43 a.m. Central); 122 passed, zero failed |
| Offline workflow guards | 205 passed: 54 expiry, 34 A-14 and 117 hosted/CI guard tests; zero failed or skipped |
| Issued-bearer acceptance | Three genuine password grants and Auth acceptance using the original bearers |
| Listed-category exports | A: 1,024 rows; B: 20; C: 16; exact independently declared values through the actual collector/sanitizer |
| Pagination | A's 1,005 memories collected beyond the configured 1,000-row provider cap |
| Authorization boundaries | 108 applicable cross-account denials and four intended shared-household read checks |
| Request inventory | 188 total: three password grants, nine Auth reads, 173 table reads and three local sign-outs; zero refresh or privileged client requests |
| Artifact | [Sanitized receipt ZIP](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48948331547/artifacts/16605995906); exactly one member, `receipt.json`; SHA-256 matches GitHub |
| Receipt | Exact allowlisted schema, canonical JSON, source/run identity and privacy scans pass; original bytes preserved |
| Independent post-run fixture check | All 1,072 rows across 24 tables unchanged, with pinned 43-relation catalog, authority functions, grants/RLS and disabled controls verified |
| Independent Auth corroboration | All three users' last-sign-in timestamps fall inside the recorded live execution interval |
| Session cleanup | Zero sessions, refresh-token rows and unrevoked refresh-token rows in both post-run observations |
| Release controls | Billing, purchase binding, grace and feature enforcement remain false; no App Owner or adult eligibility rows |

The [preflight record](A17-RUN-48948331547/preflight.json) includes fresh management
verification, API/Auth dashboard observations and secret-name presence only.
All four named secret environment values were masked in GitHub job logs. The
[original receipt](A17-RUN-48948331547/receipt.json) and
[independent verification record](A17-RUN-48948331547/verification.json) contain
no credentials, actor UUIDs, email addresses, raw exported records or provider
response bodies. Raw job logs and the private fixture input are not committed.

Artifact SHA-256:
`1a5828b190ef033c1afe9b0723ed575229905eaf81f219cd6f1e3435f1269b8f`.
Receipt SHA-256:
`388d9c752992dc951137c16dc77afdb003dcd08140efafd63cdc79ce708f1f79`.
GitHub's artifact retention ends December 19; the original receipt is preserved
in this repository independently of that expiry.

## Scope and retained resources

This closes the bounded 20-category hosted client path. It does not close the
complete-account export requirement: C's four shared household categories remain
readable but omitted by the current owner-only exporter. The privacy inventory
also records additional account data, protected service data and device media
outside the current export contract. Do not treat the expected C omission as a
full shared-adult export pass.

Current V2 iPhone file save/reopen/share, language, account-switch and native cache
lifecycle evidence is still required. No signed build, physical-device test,
Apple transaction, checkout, price change or production operation occurred.
A-03 remains blocked by the expiration-specific Edge diagnostic under SU-592932;
A-14 retains its previously verified scoped PASS. Full Stage A, Apple StoreKit
and membership production release remain BLOCKED.

The three disposable A-17 users, 1,072 fixture rows and four named A-17 repository
secrets are retained. Session sign-out is verified; fixture retirement is not
complete. No account, secret or fixture was automatically deleted. Review those
specific A-17 resources separately before eventual manual retirement; preserve
Staging V2 and unrelated resources. These users have now signed in and no longer
satisfy the initial fresh-user preflight. Never disguise that state or replay
the seed to obtain another pass.

Next: resolve the documented complete-account/shared-adult export scope and
retention behavior offline, then prepare the separately approved signed V2
device qualification. The one-run approval used here is consumed.

Only documentation and sanitized evidence changed after the reviewed execution.
The receipt checker and integrity/privacy/link checks were executed locally;
the earlier 952 Node and 11 Python offline results remain historical validation
of the unchanged runner. They were not rerun for this evidence-only update.
