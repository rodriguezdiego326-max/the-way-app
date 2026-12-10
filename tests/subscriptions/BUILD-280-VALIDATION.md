# Build 280 — four checks pass; offline cold start fails

Updated December 9, 2026, Central time.

The owner reports **Build 280 installed**, with focused checks **1–4 PASS and 5 FAIL**. The offline cold start stopped at the profile gate before the Bible could open. The online portion of check 5 is not established by this report. The earlier ten passing checks remain evidence for the previous installation only.

## Evidence and build identity

- Current release branch: `codex/ios-subscription-release-integration` at `b32f5acd6eb9d44643ca82011cf30777c35c23db` when this record was prepared.
- That exact source commit passed subscription workflow run `48419879852` and application/isolated-security workflow run `48419880022`.
- These source checks do not establish which source commit produced the installed Build 280. No matching Codemagic log, signed IPA, or packaged-asset report has been inspected.
- Both source checkout flags remain false. Installation alone does not establish the signed app's markers or a successful purchase.
- The tracked Xcode build number is a template; Codemagic allocates the actual distribution number. Do not infer an installed build/source mapping from the template.

## Focused physical-device checks

These checks cover the reader changes described in the [internal candidate record](INTERNAL-CANDIDATE-2026-12-09.md). Results below are owner-reported; the supplied screenshot additionally corroborates the visible failure in check 5.

| Test | Action and pass condition | Result |
|---|---|---|
| 1. Launch and checkout protection | Open and restart the app. Existing account access works. Membership copy is readable in English and Spanish; purchase and restore remain disabled. | PASS — owner-reported; offline relaunch is separately failed in check 5. |
| 2. WEB text and headings | Psalm 3's David/Absalom heading appears before verse 1, outside the numbered verse. Psalm 9:16 includes “Meditation. Selah.” Psalm 119 has ALEPH before verse 1 and BET before verse 9. Habakkuk 3:3 and 3:9 retain Selah inside the verse before the following sentence. Headings do not alter verse numbering or selection. | PASS — owner-reported. |
| 3. Word markings, online | Create a word marking in WEB Habakkuk 3:3, such as on “His glory covered the heavens,” then reopen the chapter. Switch to RV1909 and back: the English word marking does not paint Spanish text and reappears correctly in WEB. If an affected older mark exists, verify its original words. If an unresolved-mark notice appears, “Review saved word markings” retains the saved wording. Record the older-mark/notice branches as not exercised when no applicable saved record exists. | PASS — owner-reported overall; conditional older-mark and unresolved-notice branches are not separately established. |
| 4. RV1909 text cleanup | Check the end of 1 Crónicas 1 and a Gospel chapter: publisher navigation and “Public Domain” material must not appear as Scripture. 1 Samuel 23 ends at the source's nonempty verse 28, without fabricated verse 29. | PASS — owner-reported. |
| 5. Offline reading and existing access | With networking off, relaunch, read WEB and RV1909, change books/chapters and text size, and confirm the corrected passages load. Restore networking before checking existing notes/bookmarks and briefly opening Family, My Church, Ask, and Prayer. | FAIL — offline cold start is blocked at the profile gate. The subsequent online portion is not established. |

Create and persist word markings, notes, and bookmarks while online. The offline check covers packaged Scripture reading, not offline synchronization of account data. No real purchase, restore transaction, or account deletion is required by this checklist.

## Check 5 failure evidence

The owner supplied IMG_4335.png, retained outside the repository. The screenshot shows the Airplane Mode indicator and a device clock of 7:35, with “Could not load your profile” and “Your profile status could not be confirmed. Check your connection and try again.” The only visible actions are “Try again” and “Sign out”; the Bible is not accessible from this state. The image does not independently establish the installed build number, source commit, or an exact timestamp.

This failure occurs at the profile gate before offline Scripture can be reached. Offline WEB/RV1909 loading, navigation, and text-size behavior therefore remain unvalidated in this run. The online notes/bookmarks and Family/My Church/Ask/Prayer portion of check 5 is also unconfirmed. The reported check 3 pass does not separately establish whether an affected older mark or unresolved-mark notice was exercised; those conditional outcomes remain unconfirmed rather than assumed passed or not applicable.

## Acceptance boundary and next step

Build 280 has **not passed the focused device gate**. Preserve the four owner-reported passes and the observed offline failure. The source repair was subsequently signed and uploaded as Build 281; the owner confirms installation and 5A/5B/5C PASS in [BUILD-281-VALIDATION.md](BUILD-281-VALIDATION.md). The regression is closed on that replacement, not retroactively on Build 280. Do not promote installation, source tests, or earlier device results to a Build 280 pass.

The replacement's signed source/build identity and focused retest are recorded separately. This record retains the original Build 280 outcome and its source-identity limits. Public release and payment activation remain governed by [RELEASE-GATES.md](RELEASE-GATES.md).

At this record's original checkpoint, Apple reports FB25797217 and FB25926088 were submitted without a verified technical resolution, and additional Feedback Assistant attachment uploads were unverified. Later owner-reported submission/email activity is distinguished from those inspected receipts in [RELEASE-GATES.md](RELEASE-GATES.md); do not use this historical record to request duplicate filings. Recording the Build 280 result itself performed no live Apple request or checkout unlock and established no new signed build.
