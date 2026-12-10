# December 9 internal candidate: development closure

The Scripture text corrections and source verification recorded below are complete for the candidate on `codex/ios-subscription-release-integration`. Build 280 subsequently exposed an offline cold-start failure at the profile gate; device acceptance remains open. Production billing and both native checkout flags remain disabled. This is an internal candidate record, not a public-release decision.

## Changes ready for the next signed build

- RV1909: structurally remove publisher footers; all 31,084 nonempty verses match independently parsed publisher USFX and HTML.
- WEB: restore 74 omitted poetic expressions and 143 positioned headings from the signed June 14, 2017 source; all 31,098 nonempty verses and all headings match independently parsed source content. Existing verse numbers remain unchanged.
- Protect saved word marks by checking their saved text in the selected translation. Preserve stored records, align unique matches, and expose unplaced records in a localized review notice.
- Identify both reader sources and the historical WEB edition in English and Spanish.
- Pin original source evidence and verify source, web output, synchronized iOS resources, and extracted signed-IPA Bible assets.
- Update supported dependency versions. The production dependency audit reports zero findings; one unresolved development-only tar finding remains documented.

## Local verification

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

The remote checks attached to the final pushed commit are additional evidence. Consult the [app validation workflow](https://github.com/rodriguezdiego326-max/the-way-app/actions/workflows/ios-build220-validation.yml) and [subscription workflow](https://github.com/rodriguezdiego326-max/the-way-app/actions/workflows/subscription-entitlement-policy.yml) for that exact commit. Older run successes do not validate later changes.

## Next executable step: one locked signed iPhone candidate

Use Codemagic workflow **SOLAPATH — Locked Subscription Release Candidate (Internal Only)** on `codex/ios-subscription-release-integration`, after the pushed commit's checks succeed. The allocator chooses the next unused build number; do not reuse or invent one in this record. Record the actual source commit, IPA build number and signing/build logs.

The workflow now pins Node 22, runs converter/original-edition/reader tests, checks assets before and after the web build, stops on native sync failure, and checks copied and signed-IPA assets. Both native checkout compile flags must remain false and signed activation markers must not be true. Internal-only export and unique build-number checks remain required.

This workspace has verified web compilation and Capacitor asset copying. It has **not** independently inspected a matching signed Xcode/IPA build. The owner subsequently reports **Build 280 installed**, with checks **1–4 PASS and 5 FAIL**. Its Airplane Mode cold start stops at “Could not load your profile” before the Bible can open. The online portion of check 5 and conditional older-mark/unresolved-notice checks are not separately established. Repair verification and physical-device retest remain pending; no fix is marked verified. Full evidence and source-identity limits are recorded in [BUILD-280-VALIDATION.md](BUILD-280-VALIDATION.md). The owner's prior 10/10 device passes remain valid evidence for the previous installation only.

## Focused physical-device checks for the new candidate

1. Start and restart the installed app; confirm existing account access, English/Spanish membership copy and disabled checkout/restoration.
2. In WEB, read Psalm 3, Psalm 9:16, Psalm 119 around verses 1/9, and Habakkuk 3:3/9. Confirm source headings and restored text, including expressions inside verses.
3. Verify an existing word highlight/keyword mark after a restored expression, create another mark, reopen the chapter and switch translations. Correctly placed marks stay on their words; unresolved records remain available in the review notice and Spanish marks are not painted over English words.
4. In RV1909, inspect chapter endings in 1 Chronicles 1 and a multiword Gospel title; confirm no navigation or Public Domain text. Check 1 Samuel 23: no fabricated text is introduced for the empty publisher marker.
5. Toggle WEB/RV1909 and check offline reading after relaunch, notes/bookmarks, text size and chapter navigation. Repeat the relevant Family/Church/Prayer regressions from the prior locked build.

## External release gates remain

Genuine Apple sandbox transactions/notifications, hosted staging with real Auth and household lifecycle tests, final paid scope, retention/privacy decisions, independent Family eligibility procedure, other resource/route rights, and signed-build/device evidence remain open. The earlier December 9 inbox check found only automated acknowledgments; that observation is superseded by Linda's DTS response at 21:13 UTC, the owner's sent reply at 21:21:33 UTC, and acknowledgment at 21:22:16 UTC. This correspondence does not resolve either Apple failure. The [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) records the preserved sample and prepared, not submitted, Feedback Assistant work. The [release gates](RELEASE-GATES.md), [closure runbook](RELEASE-CLOSURE-RUNBOOK.md), [Scripture provenance](SCRIPTURE-PROVENANCE.md), and [dependency audit](DEPENDENCY-AUDIT.md) define the remaining boundaries. This development milestone performed no paid launch, live restriction, production migration, scheduling, public submission, or external email; the owner's separately confirmed DTS reply is recorded above.

## Filing status addendum — December 9, 2026

This addendum supersedes the earlier prepared/not-submitted status above. With explicit user authorization, notification report **FB25926088** was filed, the **FB25797217** supplement was posted, and the notification occurrence-time correction was posted and verified. The exact historical API failure time remains unknown. Only diagnostic attachment uploads remain pending for this filing work; both reports remain Open and other release gates remain unchanged. Both native checkout compile flags remain false. See the [current Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) for submission receipts and evidence limits.
