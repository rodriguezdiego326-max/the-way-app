# December 9 internal candidate: Build 281 offline-recovery closure

The Scripture text corrections and source verification recorded below are complete for the candidate on `codex/ios-subscription-release-integration`. Build 280 exposed an offline cold-start failure at the profile gate. The repair was signed and distributed as **0.3.1 (281)**, and the owner now confirms **281 installed — 5A PASS, 5B PASS, 5C PASS**. This closes the focused offline-recovery milestone. Production billing and both native checkout flags remain disabled; public release gates remain open.

## Source changes included in Build 281

- RV1909: structurally remove publisher footers; all 31,084 nonempty verses match independently parsed publisher USFX and HTML.
- WEB: restore 74 omitted poetic expressions and 143 positioned headings from the signed June 14, 2017 source; all 31,098 nonempty verses and all headings match independently parsed source content. Existing verse numbers remain unchanged.
- Protect saved word marks by checking their saved text in the selected translation. Preserve stored records, align unique matches, and expose unplaced records in a localized review notice.
- Identify both reader sources and the historical WEB edition in English and Spanish.
- Pin original source evidence and verify source, web output, synchronized iOS resources, and extracted signed-IPA Bible assets.
- Update supported dependency versions. The production dependency audit reports zero findings; one unresolved development-only tar finding remains documented.

## Earlier local source verification

The [machine-readable record](evidence/development-closure-2026-12-09.json) records:

| Check | Result |
|---|---|
| Subscription policy/database-fixture/adapter tests | 157 passed |
| Existing app, membership, church, notification and layout regression | 105 passed |
| Scripture, saved-mark alignment and locked customer-release client | 28 passed |
| Python converters and build allocator | 25 passed |
| TypeScript and language contract | Passed |
| Lint | 0 errors; 8 existing warnings |
| Production web build | Passed; existing large-chunk warning remains |
| Independent original text comparison, including built output | Passed |
| Source, emitted and copied iOS Scripture inventory | All 134 files passed |
| Production dependency audit | 0 findings |
| Full dependency audit | 1 unresolved development-only finding |

These are the original development-closure results. The later offline-reader repair, its local checks, and exact-source remote verification are recorded in [OFFLINE-BIBLE-RECOVERY.md](OFFLINE-BIBLE-RECOVERY.md); the totals above are not a new test run or a device result.

## Signed candidate and focused device evidence

Build 281's source is **9f02905aa6150486e2f3b1a9fa34a1abca7763d6**. [App/isolated-security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [subscription policy run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198) both succeeded on that exact commit.

[Codemagic run 6b1a05b93bf0ed57602021e7](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) finished successfully using **SOLAPATH — Locked Subscription Release Candidate (Internal Only)**. Its logs verify signed **0.3.1 (281)**, all **134 packaged Scripture assets**, internal-only export, disabled checkout markers, and push entitlement. Upload and Apple internal testing availability were confirmed. This records the signed-identity/package checks; no full IPA archive checksum is claimed.

The owner-reported results remain separated by installation:

| Installation and check | Recorded result | Scope |
|---|---|---|
| Build 280 checks 1–4 | PASS, owner-reported | Launch/checkout protection, WEB text/headings, online word markings, and RV1909 cleanup |
| Build 280 check 5 | FAIL | Airplane Mode cold start blocked at the profile gate; preserve [the failure record](BUILD-280-VALIDATION.md) |
| Build 281 check 5A | PASS, owner-reported | Offline cold start reaches the public reader |
| Build 281 check 5B | PASS, owner-reported | Both translations, book/chapter navigation, text size, and offline relaunch |
| Build 281 check 5C | PASS, owner-reported | Explicit online return, the specified existing-account observations, and checkout locks |

See [Build 281 validation](BUILD-281-VALIDATION.md) for the focused acceptance record. Conditional affected older-mark/unresolved-notice branches remain unconfirmed. Do not transfer Build 280's checks 1–4 or the prior installation's 10/10 result into a full Build 281 pass.

## Next milestone: hosted-staging qualification preparation

Prepare the [hosted-staging execution packet](RELEASE-INTEGRATION.md#next-milestone-hosted-staging-qualification-preparation): exact-source host/database artifact digests, intended nonproduction destination and operator, synthetic account/scenario matrix, expected Auth/household/quota/deletion/recovery results, and unresolved decision prerequisites. Existing integration/API/Family/rights checks and the [hosted recovery plan](RELEASE-CLOSURE-RUNBOOK.md#4-validate-hosted-staging-and-recovery) provide the scenario references. Keep the separate direct Library policy explicit and all activation controls OFF. This preparation requires no new app build or live SQL/environment change.

## External release gates remain

Genuine Apple sandbox transactions/notifications, hosted Auth and household lifecycle validation, implemented coverage of the owner-approved plan promises and unresolved usage caps, retention/privacy decisions, independent Family eligibility procedure, and other resource/route rights remain open. Completed WEB/RV1909 source-edition comparisons do not approve unrelated commercial content. The [release gates](RELEASE-GATES.md), [closure runbook](RELEASE-CLOSURE-RUNBOOK.md), [Scripture provenance](SCRIPTURE-PROVENANCE.md), and [dependency audit](DEPENDENCY-AUDIT.md) define those boundaries. Build 281's focused success does not activate payments, apply production migrations, schedule workers, or authorize public submission.

## Apple filing evidence and newer owner report

The [last directly inspected Apple receipts](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirm notification report **FB25926088**, the **FB25797217** supplement, and the notification occurrence-time correction. A newer owner report says a report was submitted and email sent. No new report identifier or current attachment inventory is inferred, and the older upload status is not treated as current. Do not request duplicate filing based on that older record. The exact historical API failure time and genuine lifecycle evidence remain unresolved in the inspected record. Both native checkout compile flags remain false.
