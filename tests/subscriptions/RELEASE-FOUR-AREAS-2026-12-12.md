# Four release areas — December 12, 2026

Status: development checkpoint; **release remains blocked**. This record supersedes stale current-status statements in the older runbook while preserving their historical evidence. Installed SOLAPATH Staging Build 305 remains the bounded v4 device result. No signed build, production activation, new Apple test request or public submission occurred in this checkpoint.

| Area | Verified progress | Remaining gate |
| --- | --- | --- |
| A-17 export and retention | Existing v4: 50 categories / 442 fields, genuine staging results and Build 305 controlled cache evidence. New bounded hosted v5: 62 categories / 488 fields, 23/23 genuine-client checks and independent zero-session/data-preservation verification. Isolated staging UI now integrates the qualified v5 collector. | Native and device qualification; remaining relation/store coverage; all 15 retention decisions. |
| A-03 session expiration | Prior genuine same-bearer denial remains valid. Supabase case SU-592932 has an acknowledgement. | Expiration-specific Edge evidence is still absent. Generic asymmetric JWT rejection does not identify expiration as the cause. |
| Apple subscriptions | Notification TEST delivery already succeeded December 11. Live receiver v7, its seven runtime files, HTTP 200 verified receipt and the matching private receipt were independently reconciled. FB25926088 is investigation complete, works as currently designed. | FB25926960 remains Open. Genuine purchase, restore and the full subscription lifecycle are not qualified. |
| Security, recovery and final release | Staging V2 leaked-password protection enabled under the current plan. No critical dashboard security findings. Fresh dependency audit has zero vulnerabilities; 561 offline tests, typecheck, language, 134 Scripture assets and web build pass. | Eleven callable-definer warnings require their scoped review; hosted restore, current final-device regression, product/rights/privacy decisions and release evidence remain open. |

## A-17 candidate boundaries

The [billing projection](staging-export/billing/README.md) documents all 14 billing relations. Twelve receive explicit requester-only projections; the derived membership view and global content-rights registry have separate dispositions. The [deletion map](staging-export/billing/RETENTION-DELETION-MAP.md) records actual cascade behavior and missing disposal decisions. These are engineering dispositions, not approved retention durations.

`src/lib/dataExportBilling.ts` is opt-in and is not imported by the installed device UI. Its hosted-qualified v5 envelope contains 62 categories and 488 allowed fields. The unchanged v4 collector remains the app's qualified implementation. The generated installer creates one authenticated, argument-free RPC in the exact staging project only after catalog, authority, account, session and disabled-control checks. The one-function package and 1,045 inactive synthetic rows have been installed in Staging V2. [Run 113](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49058637298) passed all 23 genuine-client checks at `02fe317`; the independent verifier then proved all 3,176 original application rows and the fixture unchanged, with zero sessions and refresh tokens. [The new qualification evidence](evidence/A17-BILLING-QUALIFICATION-2026-12-12.json) preserves the installation and client receipt separately.

The current v4 ledger still reports 103 unexported relations (19 hosted, 84 source-only), 15 open retention decisions and six non-relational stores. Fourteen billing relation dispositions now exist in the candidate review; they do not reduce the installed-v4 gap or establish full-account coverage. Preserve Run 19, Build 299 and Build 305 receipts with their original source pins.

## Apple evidence reconciliation

The [December 11 correction](../../docs/apple-sandbox-notification-correction-2026-12-11.md) was on a separate branch and was missing from this lineage. Its reviewed verifier, compatibility adapters, tests and license are now incorporated. The seven runtime files are byte-for-byte equal to live `apple-sandbox-notifications` v7. No deployment was performed here.

The original [successful notification run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1c5931dbc5e1154478e4e4?open-step=build-step-4) ran at 20:23:37–20:23:43 UTC on December 11. The independent log records `receipt_stored`, verified true and HTTP 200. The exact signed-time, notification ID and hash match one durable private receipt; there is one total diagnostic receipt. TEST delivery does not prove purchase entitlement processing or StoreKit recovery.

Live Feedback Assistant review on December 12 confirmed:

- [FB25926088](https://feedbackassistant.apple.com/feedback/25926088): investigation complete, works as currently designed. Apple's December 11 message says configuration had updated by then.
- [FB25926960](https://feedbackassistant.apple.com/feedback/25926960): Open; the evidence ZIP and sysdiagnose are attached. No new Apple technical resolution is visible. The owner's recorded refresh error 14, restore error 21 and empty sandbox ledger remain unresolved.

No duplicate case, attachment or support message was submitted. Do not rerun a signed checkout build merely because notification delivery is fixed.

## Security and recovery observations

With the owner's explicit approval, Staging V2 (`axlfbhiedcrefyffmfvs`) email leaked-password protection was enabled and saved. The dashboard shows ENABLED and the connected security checker no longer reports that warning. No plan upgrade occurred. The checker has no critical security findings; its eleven authenticated SECURITY DEFINER warnings remain separate from the password setting, including the newly reviewed active-requester billing export RPC.

The dashboard shows completed scheduled database backups from December 12 at **12:08:50 a.m. Central** and December 11 at **4:16:55 p.m. Central**. Storage objects are excluded. Backup availability is verified; restoration, restored data integrity, storage recovery and recovery time are not. No restore or paid project was started.

The development-only tar dependency is now scoped to 8.0.2 under `@capacitor/cli`. All production dependency entries are identical to the base lock. Six toolchain tests exercise the actual CLI extractor against all five bundled archives and preserve a sibling control file. This override is outside the upstream declared tar 7 range; the tested extraction path is documented rather than described as upstream-supported. A fresh signed build remains necessary before attributing the changed toolchain to a native artifact.

## Verification and next execution

The original [source-bound checkpoint](evidence/RELEASE-FOUR-AREAS-2026-12-12.json) preserves its 504-test result. The later exact-source manual Run 113 passed **561 tests across 44 files**, zero failures or skips, plus audit, typecheck, language, all 134 Scripture assets and web build. Lint has zero errors and seven existing warnings; the build retains its large-chunk warning. These counts describe this manifest, not every repository test. The branch push workflow carries no hosted credentials. The existing validation workflow exposes the separate billing job only for an exact-source, first-attempt manual run on the isolated branch.

The isolated staging source now integrates v5 on `codex/a17-billing-export-v5`. Its expanded 46-file offline manifest passes 605 tests locally. The next gate is distinct unsigned native validation followed by signed-package and physical-device qualification; see [the staging integration scope](STAGING-EXPORT-BILLING-V5.md#staging-integration-candidate). The installed Build 305 remains the 50-category v4 device result. Resolve the other 89 relation dispositions, six store scopes and 15 retention/disposal decisions separately. A-03 requires a concrete provider diagnostic change before another expiry run. Apple requires an actual StoreKit fix or a supported changed test condition before another purchase/restore qualification. Recovery requires a reviewed isolated restore procedure and a target with no unapproved cost. Product rights, final benefits/caps and release disclosures retain the gates in the main register.

This checkpoint does not close any of the four broad release areas or authorize release activation.
