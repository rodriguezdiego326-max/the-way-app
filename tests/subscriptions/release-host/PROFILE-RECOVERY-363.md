# SOLAPATH · Profile recovery after interrupted deletion

December 19, 2026 · Isolated iOS candidate · No release authorization

[Integrated run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50527583021) · [Source](https://github.com/rodriguezdiego326-max/the-way-app/tree/d8c2b86d0734ab2bee3d0082d3c5d8a3ef3fbf80) · [English and Spanish review draft](https://github.com/rodriguezdiego326-max/the-way-app/blob/d8c2b86d0734ab2bee3d0082d3c5d8a3ef3fbf80/tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md#privacy-and-account-help-for-review)

## What changed

The earlier billing check stopped a login with a missing profile. If sign-in removal failed, the person could still reach setup from a separate device. The candidate now keeps an unresolved deletion separate from the short retry lock.

- The [closure procedure](https://github.com/rodriguezdiego326-max/the-way-app/blob/d8c2b86d0734ab2bee3d0082d3c5d8a3ef3fbf80/tests/subscriptions/release-host/customer-closure/session.sql) records only the outstanding Auth ID in a restricted table. A failed data step rolls this change back. After a successful data step, a retry can still finish removing the login.
- The profile trigger checks the same identity after caller permissions pass. The billing predicate also denies new session checks while the pending ID exists, even if a profile is visible. Successful removal of the Auth user clears the pending ID.
- The [setup screen](https://github.com/rodriguezdiego326-max/the-way-app/blob/d8c2b86d0734ab2bee3d0082d3c5d8a3ef3fbf80/src/components/Onboarding.tsx) offers manual review or sign-out when the profile write returns the specific pending-deletion response. Ordinary errors keep the existing recovery path. Opening review never submits a deletion.

## Results

| Milestone | Checks and observations |
| --- | --- |
| 2 · Ask | Two sessions sent English and Spanish requests during a simulated pending deletion. Neither request spent any allowance. The fixture deliberately retained a profile to test the separate pending check. |
| 3 · Paid access | The marker appeared after the client saved its purchase reminder. No simulated Apple sheet opened, no purchase was recorded and no reminder remained. The surviving account retained access. An identity created with the original email could complete profile setup without claiming the previous purchase. |
| 4 · Privacy | The isolated deletion fixture checked 24 conditions, including a final audit failure, retry and survivor isolation. A second database connection attempted to create a profile while deletion was waiting to commit. The test observed the blocked writer and then confirmed rejection after commit. Two signed-in sessions also failed to recreate the profile after a forced Auth failure. A retry removed the pending ID. |
| 6 · Review | The React suite checked the pending screen in both languages, a different conflict, account switching and manual confirmation. The review draft matches both button labels. |

The tests use one-use Supabase stacks, synthetic identities, simulated purchase proofs and a simulated device. The end-to-end deletion fixture and checkout fixture are separate. The latter installs only the relevant tables, trigger and billing predicate. It does not run the deletion endpoint during a purchase. Coverage includes 791 privacy tests, 332 client tests and 480 simulated native cases. The dedicated 20 React tests overlap the privacy suite.

## Staging V2

The [read-only preflight](https://github.com/rodriguezdiego326-max/the-way-app/blob/d8c2b86d0734ab2bee3d0082d3c5d8a3ef3fbf80/tests/subscriptions/release-host/profile-closure-readiness.sql) found no unmatched active login, profile or session. Profile row security was enabled and the signed-in role had an insert path. Additional catalog checks found the expected starting billing predicate and restrictive session policy. Neither the new guard nor the closure entry point is installed. The catalog still has 45 of 59 direct and one of three related tables. Billing was disabled with no open checkout windows or remaining probes. The staging alert returned quiet.

## Before enabling

1. Decide how to handle a person who never retries after sign-in removal fails. The pending ID has no automatic expiry and remains until that Auth identity is removed. Review retention, recovery and access policy before deployment.
2. Rehearse the complete hosted service and profile policies with disposable users. Verify that the intended backend returns the specific closure response to setup. A generic permission denial must not be interpreted as confirmation of deletion.
3. On the next signed test build, use an account separate from the Apple renewal tester. Check setup, sign-out, manual confirmation and device cleanup on both devices and in both languages. Repeat the checkout interruption with sandbox purchase controls.
4. Confirm the source and provider decisions, independent Family reviews, signed purchase evidence, external alerts, recovery records, prices, review accounts and screenshots. No Apple settings, public listing, production database or signed build changed in this work.
