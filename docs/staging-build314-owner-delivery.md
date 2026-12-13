## Build 314 delivered to the owner • December 13, 2026

[Codemagic delivery](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1f2281dbc5e1154479f23d) completed at 5:00 p.m. Central. Apple accepted the existing signed SOLAPATH Staging 0.3.1 (314) package once. The delivery worker confirmed VALID, INTERNAL_ONLY and IN_BETA_TESTING for Apple build 105f6e6a-bb33-4150-9123-d1b044024599. The existing SOLAPATH Staging - Owner group contains one verified tester. No individual testers, automatic distribution, public link, rebuild, production release or new testers. Existing assignments were preserved.

The signed source is 095a14020a48da0f65db416c9b9a1456f46fc9a0. Delivery ran from c4825702d12914c654c03997ff03d48b50924eaa after all 25 guard tests passed. Independent receipt checks matched the package hash, account, group and final Apple state. Temporary transfer controls and encrypted IPA are removed from the delivery branch tip. Encrypted bytes remain in Git history. The local transfer key was deleted. This does not establish deletion of job inputs or prior records.

### Physical iPhone checks still needed

1. Update SOLAPATH Staging in TestFlight. Confirm 0.3.1 (314) and open it. Confirm the original SOLAPATH remains installed and separate.
2. Use the existing synthetic accounts only. Save original JSON for English A, switch to B and confirm A’s download clears, then switch to Spanish C and confirm B’s download clears. Expected hosted totals across 72 categories are A 6,105, B 74 and C 74. Compare exact contents, including the empty device cleanup queue for this isolated export target. Counts alone cannot prove isolation.
3. Cancel and retry sharing in English and Spanish. Confirm readable retry files. After signing out, run the resume and restart cache checks and save the diagnostic report. Check final server sessions and fixture integrity before declaring a phone pass.

Build 312 remains the last completed physical-device baseline. Build 314 covers the isolated v9 export target. The full production app and A-17 remain open.

Receipt archive SHA-256 `bf74c1e898b1ac28591dd753889fa3c90348039232c9b93abfb044a77039ed00`
