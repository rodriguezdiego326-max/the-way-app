# Build 281 — offline recovery accepted

Updated December 9, 2026, Central time.

**The owner confirms Build 281 installed and checks 5A, 5B, and 5C PASS. The Build 280 offline-startup regression is closed on this replacement.** This is a focused internal-device acceptance, not approval for public release or payment activation.

## Owner evidence

The owner first reported “Test 5 pass,” then explicitly confirmed:

> 281 installed — 5A pass, 5B pass, 5C pass.

These results are owner-reported physical-device evidence. No new screenshot, recording, device log, or independent remote-device execution is claimed.

| Check | Reported scope from the issued retest | Result |
|---|---|---|
| 5A — Offline launch | Airplane Mode with Wi-Fi off; fully close and reopen SOLAPATH; reach the offline Bible directly or through Read Bible offline without profile verification preventing reading. | PASS — owner-reported. The automatic versus manual entry route was not separately reported. |
| 5B — Offline reading | Read WEB and RV1909; change books, chapters, and text size; close and reopen while offline and retain access to reading. | PASS — owner-reported. |
| 5C — Reconnect | Restore networking, select Return to SOLAPATH, load the existing account, confirm notes/bookmarks and Family, My Church, Ask, and Prayer access, and retain membership checkout protection. | PASS — owner-reported. |

## Candidate identity and independent build evidence

| Evidence | Verified value |
|---|---|
| Signed application | SOLAPATH, com.rfgforge.solapath, 0.3.1 (281) |
| Application source | 9f02905aa6150486e2f3b1a9fa34a1abca7763d6 |
| Branch | codex/ios-subscription-release-integration |
| [GitHub app and isolated-security workflow](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) | SUCCESS for that source |
| [GitHub subscription policy workflow](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198) | SUCCESS for that source |
| [Codemagic locked internal run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) | Finished successfully; signed identity, internal-only export, disabled checkout markers, push entitlement, and all 134 packaged Scripture assets verified |
| Apple upload | Successful; delivery UUID 8ded4078-9fa0-40d9-b7af-2b934c77b5f9 |
| [App Store Connect TestFlight](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6803636196/testflight/ios) | Build 281 Internal, Testing, assigned to SOLAPATH Internal, observed before the owner's installation confirmation |

The signed build's source mapping comes from the verified build and Apple records. The installation and device behavior come from the owner's confirmation; these are distinct evidence sources. Later documentation-only commits do not change the source packaged in Build 281.

## Acceptance and limits

- Accept the focused offline launch, reading, and online recovery checks on installed Build 281. No additional build or repeat of this test is required solely to record the pass.
- Preserve [Build 280](BUILD-280-VALIDATION.md) as 1–4 PASS / 5 FAIL. Its four passes are historical evidence, not a fresh execution of checks 1–4 on Build 281.
- Conditional older-word-mark and unresolved-mark-notice cases from check 3 remain unconfirmed. This retest does not establish those branches or a complete new-build regression suite.
- No real purchase, restore transaction, account deletion, hosted staging lifecycle, or Apple notification delivery is established by these results. Both native checkout compile flags remain false.
- Public subscription release remains governed by [RELEASE-GATES.md](RELEASE-GATES.md). The next independent work is hosted staging preparation and the remaining product, rights, privacy, and Apple evidence gates.

Implementation details and completed automated checks are retained in [OFFLINE-BIBLE-RECOVERY.md](OFFLINE-BIBLE-RECOVERY.md).
