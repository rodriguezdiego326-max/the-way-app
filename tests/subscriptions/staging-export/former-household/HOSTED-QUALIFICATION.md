# V7 former-household export: hosted qualification PASS

[Validate SOLAPATH Run 115](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49096898377) passed all **29 genuine-client checks** at source `6a09c2dd9becdd1d77fd4ce2f2f25e2e2b89f54d`. The live sequence ran from **4:14:54 to 4:15:09 a.m. Central on December 13, 2026**. The independently downloaded and validated [receipt](../../evidence/A17-FORMER-HOUSEHOLD-RUN115-RECEIPT-2026-12-13.json) matches the reviewed source, installation digest and run ID.

| Check group | Passed |
| --- | ---: |
| Anonymous access denied | 1 |
| Provider-issued and Auth-accepted A/B/C bearers | 3 |
| Exact 69-category / 520-field A/B/C exports | 3 |
| Existing v6 fields unchanged | 3 |
| A's 1,011 history rows and existing 1,005-row categories complete | 1 |
| Inactive roles confer no authority | 3 |
| Private implementation schema inaccessible through the API | 3 |
| Other-account arguments rejected | 6 |
| Current-session sign-out | 3 |
| Same revoked bearer denied afterward | 3 |

The complete expected file row counts are **A: 6,100; B: 71; C: 74**. The restricted former-household category contains **1,011 / 3 / 5** rows respectively. The three allowed fields remain the requester's role and their own issuance/acceptance dates. Exact comparison excludes invitation codes, household/row identifiers and peer information.

The runner made **224 requests**: three password sign-ins, 24 Auth reads, 166 table reads, three local sign-outs, three push-export reads, three billing-export reads, three v6 community reads and 19 former-household/protection requests. There were **zero refresh or privileged API requests**. Export RPC names identify historical data reads; no push notification, purchase, billing mutation or email was sent by this runner.

## Independent preservation and cleanup evidence

The 736,663-byte guarded packet was installed from `5fe3ddf458c36acec4777f1331cd9c6069b7ba30` under migration `a17_former_household_export_v7_and_expired_fixture`. It preserved all **5,235 existing application rows across 72 reviewed relations** and added only **1,017 expired, revoked synthetic invitations**. All pre-existing v6 exports remain unchanged.

At **4:15:53 a.m. Central**, a separate repeatable-read, read-only verifier confirmed every retained and added fixture value, old/new function definitions, catalog permissions, inactive authority and disabled release controls. It found **three users, zero sessions, zero refresh-token rows, zero MFA factors, zero active administrators, two unchanged inactive role rows and zero active adult eligibility**.

- Apply SQL SHA-256: `945777f0fc2227963c30c263a648da72656096922337b28d3475285dd1e65212`.
- Exact post-run verifier plus inventory: `65326cfc60ea3369b7f47cf77ceddb971f7fc02d46a06d9d0754177679bc4bf2`.
- Downloaded 885-byte ZIP: `0bf7654a3e4428ec42477ded5b138278f9143933d0550be1602a2fcb3a9ef6c2`.
- Sanitized 3,805-byte receipt: `29e6deced09af03707c7a9bc988c2ad479959f4a680d3197a383a6c7097d730b`.

The security-advisor findings stayed at their reviewed baseline: 22 informational default-denied-table notices and 11 existing public definer warnings, with no new finding. See the [handoff and remediation references](HOSTED-HANDOFF.md). No cleanup SQL was executed against the installed fixture; session cleanup was performed through normal Auth local sign-out. The fixture remains available for staging/native qualification.

## Regression and scope

[Release Run 12](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49096785636) passed all **954 tests**, dependency audit with zero vulnerabilities, typecheck, lint, language contract, 134 Scripture assets and the web build on the same exact source. Run 115's offline gate independently passed 954 release tests and 159 focused tests. The counts overlap and must not be added. Seven existing lint warnings, existing web import/chunk warnings and GitHub's legacy-action-runtime notices remain.

[Machine-readable qualification](../../evidence/A17-FORMER-HOUSEHOLD-HOSTED-QUALIFICATION-2026-12-13.json) records source/file identities, requests, fixture counts, logs and the independent server observation. Twelve signed-v6 source/config inputs remain byte-identical, including all six original export modules, staging entry point and cache-delivery code.

**Follow-on gate completed:** [v7 staging integration and native qualification](../../A17-V7-NATIVE-QUALIFICATION.md) passed on the separately recorded candidate. A new signed staging package, owner-only delivery and physical-device checks are next. The results above remain the historical hosted-source record; the final server inventory was not repeated for native qualification. Build 310 still uses v6. The other 69 subject-response candidates, four contributor cases, six store/provider scopes and 15 retention decisions remain open; full A-17 and release readiness remain false.
