# Build 280 — installed; focused device validation pending

Updated December 9, 2026, Central time.

The owner reports **Build 280 installed**. No physical-device results for this installation have been reported yet. The earlier ten passing checks remain evidence for the previous installation only.

## Evidence and build identity

- Current release branch: `codex/ios-subscription-release-integration` at `b32f5acd6eb9d44643ca82011cf30777c35c23db` when this record was prepared.
- That exact source commit passed subscription workflow run `48419879852` and application/isolated-security workflow run `48419880022`.
- These source checks do not establish which source commit produced the installed Build 280. No matching Codemagic log, signed IPA, or packaged-asset report has been inspected.
- Both source checkout flags remain false. Installation alone does not establish the signed app's markers or a successful purchase.
- The tracked Xcode build number is a template; Codemagic allocates the actual distribution number. Do not infer an installed build/source mapping from the template.

## Focused physical-device checks

These checks cover the reader changes described in the [internal candidate record](INTERNAL-CANDIDATE-2026-12-09.md). All results below are **PENDING**.

| Test | Action and pass condition | Result |
|---|---|---|
| 1. Launch and checkout protection | Open and restart the app. Existing account access works. Membership copy is readable in English and Spanish; purchase and restore remain disabled. | PENDING |
| 2. WEB text and headings | Psalm 3's David/Absalom heading appears before verse 1, outside the numbered verse. Psalm 9:16 includes “Meditation. Selah.” Psalm 119 has ALEPH before verse 1 and BET before verse 9. Habakkuk 3:3 and 3:9 retain Selah inside the verse before the following sentence. Headings do not alter verse numbering or selection. | PENDING |
| 3. Word markings, online | Create a word marking in WEB Habakkuk 3:3, such as on “His glory covered the heavens,” then reopen the chapter. Switch to RV1909 and back: the English word marking does not paint Spanish text and reappears correctly in WEB. If an affected older mark exists, verify its original words. If an unresolved-mark notice appears, “Review saved word markings” retains the saved wording. Record the older-mark/notice branches as not exercised when no applicable saved record exists. | PENDING |
| 4. RV1909 text cleanup | Check the end of 1 Crónicas 1 and a Gospel chapter: publisher navigation and “Public Domain” material must not appear as Scripture. 1 Samuel 23 ends at the source's nonempty verse 28, without fabricated verse 29. | PENDING |
| 5. Offline reading and existing access | With networking off, relaunch, read WEB and RV1909, change books/chapters and text size, and confirm the corrected passages load. Restore networking before checking existing notes/bookmarks and briefly opening Family, My Church, Ask, and Prayer. | PENDING |

Create and persist word markings, notes, and bookmarks while online. The offline check covers packaged Scripture reading, not offline synchronization of account data. No real purchase, restore transaction, or account deletion is required by this checklist.

## Acceptance boundary and next step

Record owner-reported results per test. A failure should identify the translation, passage or screen, and visible behavior; a screenshot is useful. Preserve conditional checks as not exercised when applicable. Do not promote installation or earlier device results to a Build 280 pass.

Once these focused checks pass, Build 280 can be recorded as an owner-validated locked internal candidate. Signed source/build identity still requires the matching build evidence. Public release and payment activation remain governed by [RELEASE-GATES.md](RELEASE-GATES.md).

Apple reports FB25797217 and FB25926088 were submitted and remain unresolved in the last verified record. Additional Feedback Assistant attachment uploads remain unverified. See [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md). No new live Apple request, checkout unlock, architecture change, or extra build is implied by this installation update.
