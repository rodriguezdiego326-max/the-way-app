# Billing privacy and retention — candidate decision record
Status: provisional; not a published privacy policy or approved deletion schedule.

## Current coverage and decision register — December 12, 2026
The [current review](A17-COVERAGE-AND-RETENTION.md) supersedes the older export counts and delivery status below. The retained version 3 ledger covers 48 categories; implemented version 4 covers 50 and awaits a refreshed aggregate audit. Run 18, Build 296's seven functional iPhone checks and the 14 native simulator cache cases retain separate evidence scopes. Build 305 has since completed two controlled physical-iPhone cache observations and owner-confirmed diagnostic completion; see `A17-PHYSICAL-CACHE-VERIFICATION.md`. That bounded evidence does not approve a retention schedule or verify provider/backup disposal.

The [retention decision register](staging-export/retention-decision-register.json) maps 18 relation-group/store scopes, with 15 open decisions. Every open entry records its purpose, export action and required evidence. Approved schedules, approval evidence and disposal verification are explicitly null; automatic purge is false. The current coverage checker rejects missing scopes, invented approvals and inappropriate exclusions, and its strict completion mode exits nonzero while requirements remain open. This is an engineering decision register, not authorization to retain data indefinitely or deploy deletion jobs.

The earlier candidate behavior and unresolved operational requirements below remain historical context. No new legal duration or provider retention setting is asserted by this update.
## Temporary export file policy — offline candidate, December 12, 2026
The app's own root Cache files named `solapath-data-export-YYYY-MM-DD[-nonce].json`
are temporary copies. The candidate removes the current copy after successful,
cancelled or failed sharing and after failed/aborted writes. It retries abandoned
copies on launch, foreground return and before another delivery. It excludes
active writes/shares from sweeps and waits for the native share promise to settle
before unlinking that file. Cleanup failure produces a fixed localized error on
delivery; another file cannot be written while stale cleanup still fails.
No directory recursion, recording deletion, secure storage access or account/secret
cleanup is included. Browser object URLs are revoked even if download initiation
fails. Copies delivered to Files or another app cannot be recalled on sign-out.
An offline test is not proof of device erasure, successful delivery, crash-time
cleanup, backup retention or a legal retention schedule. Physical V2 iPhone
qualification and the complete-account/service-record decisions remain blocked.
## Implemented candidate behavior
Family seat records reference both participant profiles with ON DELETE CASCADE. Adult review requests, eligibility and subject audit rows already cascade on membership/profile deletion. Reviewer references are nulled on reviewer profile deletion. Deleted or banned Auth accounts cannot confer or receive shared Family access. Existing account deletion and export flows must remain available without a subscription.
## Records requiring a retention decision
Purchase lineage, transaction ownership and entitlement observations contain pseudonymous account identifiers and Apple transaction identifiers. These are personal data, not anonymous data. Keeping a minimal ownership record may be necessary for fraud prevention, dispute handling or other lawful obligations; the required basis, fields and retention period have not been approved. Do not delete or transfer a purchase lineage on account deletion by default. Do not retain records indefinitely by default either. Before commercial launch, approve purpose-specific retention periods and disposal methods, including treatment of deleted accounts, support disputes, signed notification hashes, queue metadata, usage counters, backups and audit records. Define an exception process for lawful holds and customer requests; do not expose identifiers in monitoring.
## Required operational checks
- Test complete account deletion in isolated hosted Auth, including partial failure and retry, session revocation, existing Family data and billing data.
- Confirm that a deleted account cannot reclaim a subscription or share access and that a different account cannot claim its old lineage without approved ownership resolution.
- Verify the live delete_account_data function and Auth deletion ordering, including profile cascade compatibility; do not deploy candidate foreign keys without staging validation.
- Verify cancellation guidance: deleting a SOLAPATH account does not cancel an Apple subscription. Give users the Apple management path without preventing deletion.
- Approve retention schedule, privacy disclosures, access/export behavior and encrypted backup rotation; test disposal on synthetic aged records before adding any automated purge.
No live user data accessed, no deletion or retention job deployed, no new data collected.
