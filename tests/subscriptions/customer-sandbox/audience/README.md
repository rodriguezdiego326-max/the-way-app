# SOLAPATH 356 audience change

**Membership change approved. Build 356 remains held.** The December 17 signing inventory showed two automatic recipients in one regular-app group. A second group alone does not prevent exposure. The [signed IPA record](../README.md) remains the evidence for the private package.

Apple lists automatic access on [new groups](https://developer.apple.com/documentation/appstoreconnectapi/betagroupcreaterequest/data-data.dictionary/attributes-data.dictionary). The [update operation](https://developer.apple.com/documentation/appstoreconnectapi/betagroupupdaterequest/data-data.dictionary/attributes-data.dictionary) does not offer that switch. This alternative changes future delivery for one tester and was approved by the owner for this group only. The [first run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50132670509) rejected a tester identifier mismatch before any change. For the separately approved second run, check the known Staging group and pinned single tester ID, then match the exact private email against both regular testers. Reject missing or ambiguous matches. Keep the addresses in memory only. Apple may send a TestFlight notice.

1. Confirm app 6803636196, the absence of Build 356 and pending uploads for that version, one automatic group, two distinct testers and the known owner tester identity. Require every valid active build to be visible in that group's build list.
2. Create a private manual internal group, copy only the previously accessible active builds, and read back the exact list. Add only the existing second tester. Check both memberships, both groups and all active builds again.
3. Only after those checks, remove the second tester's membership in the automatic group. Keep their Apple account and current build access. Verify the original group now has only the owner, the second tester is in the manual group and the build sets are unchanged. Future builds for that tester require manual assignment.

The proposed exception to the prior zero-automatic-groups condition is limited to a single verified owner as the sole automatic recipient. The owner accepted that exception for this switch. No upload, signing, group deletion, account deletion or Staging changes are included. The workflow defaults to preview. GitHub's offline checks have no Apple credentials.

If a request stops mid-change, keep the upload blocked. Inspect the current group memberships and build lists before taking any further action. Never retry an uncertain membership removal. A partially created manual group is left intact for reconciliation.

Before any separately authorized upload, rerun the live read-only owner check immediately before submission and compare the IPA hash to the signed record. A historical receipt alone is insufficient. A new member added to the automatic group could gain access to 356, so keep the group restricted while the Sandbox build is available.
