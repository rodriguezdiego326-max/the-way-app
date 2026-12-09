# Billing privacy and retention — candidate decision record
Status: provisional; not a published privacy policy or approved deletion schedule.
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
