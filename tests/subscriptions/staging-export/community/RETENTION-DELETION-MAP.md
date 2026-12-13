# Community records: deletion and retention follow-up

Engineering review, December 12, 2026. **No retention period, disposal schedule or ownership-transfer policy is approved by the v6 export work.** This map carries forward the six relevant source-bound decisions from the [v5 relation review](../../A17-REMAINING-RELATION-REVIEW-V5.md). Current target-schema deletion behavior and provider backups still need qualification; offline export tests do not establish account-wide erasure.

| Relation | Reviewed stored-record lifecycle | Remaining decision and evidence |
| --- | --- | --- |
| private.app_admins | Source profile deletion cascades; role revocation immediately removes authority. Exported inactive status is historical information only. | Decide minimal role/audit history and verify profile deletion plus loss of authority. Export does not create a retention log. |
| public.church_profiles | Latest source account deletion clears user_id and marks source as released, preserving the shared church. | Review free text for departing-user content before release; define shared ownership/succession and verify residual identifiers. Released rows cannot be attributed by text similarity. |
| public.circles | Source definition lacks an owner foreign key; latest account-deletion function does not explicitly remove owned circles. | Define ownership transfer or disposal, handle other members' dependencies, and verify deletion/retry with two unrelated accounts. |
| public.family_account_memberships | Profile/membership cascades and household owner succession govern related rows. | Verify exit and owner deletion against the target schema. Former membership history is not recovered or retained by this projection. |
| public.family_invitations | Family deletion cascades; profile deletion clears issuer/acceptor references. Expiry alone does not remove the row. | The [v7 response](../former-household/HOSTED-QUALIFICATION.md) restricts former-household records to stored own-action role/dates and passes hosted qualification. Native/device qualification and history lifetime remain open. Verify aged disposal and profile-null history without exposing the code or another adult. |
| public.sermons | Latest account-deletion source removes the requester's sermons. | Inspect downstream note cascades and verify cross-account preservation before qualifying account deletion. |

The existing [retention proposals](../../A17-RETENTION-PROPOSALS-V5.md) remain proposals: protected-operation history suggests 180 days after closure, while shared-community membership/invitation history suggests 90 days after exit/closure. The export does not enforce either period. Each final decision still needs a purpose, maximum period, trigger, owner, exceptions, provider/backup handling and disposal verification.

Current-household authorization restricts the automatic export; it is not a retention trigger or proof that older records have been erased. Copies already saved or shared by the requester are outside app recall. No new disposal, transfer, provider configuration or retention automation is part of this candidate.
