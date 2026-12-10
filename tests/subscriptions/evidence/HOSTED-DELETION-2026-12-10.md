# SOLAPATH authenticated account deletion

**December 10, 2026 · Seven of 37 hosted scenarios passed.** The [successful run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48596274946) adds A-18 through A-21 to A-08, A-23 and A-24. Checkout and all billing controls stayed off. This was a staging exercise with disposable users. It made no production or Apple purchase requests.

[Sanitized receipt and gateway request IDs](HOSTED-DELETION-2026-12-10.json) · [Source used for the run](https://github.com/rodriguezdiego326-max/the-way-app/commit/0ee8f5acad927589926389b2139a2ea7f80fd8df) · [Earlier database and simulator evidence](DELETION-DATABASE-2026-12-10.md)

## Results

Seven confirmed synthetic accounts signed in through Supabase Auth. The test used ordinary user access tokens for every request to `delete-account`. A staging administrator created only the test identities, set the test marker, prepared the fixtures, and compared results. The app's deletion handler took the subject from Auth. The [staging wrapper](../staging-deletion/build.mjs) additionally required the exact staging project, a server-set fixture marker, a reserved test email domain and a [matching active session](../staging-deletion/verify-active.ts). The session check and data deletion remain separate operations.

| Hosted scenario | Result | Observed behavior |
| --- | --- | --- |
| A-18 · Account deletion | PASS | A signed-out session failed even while another session for the same owner remained active. The valid owner session later completed deletion. Profile, prayer, usage, seat, review, session and Auth records disappeared as expected. Other accounts remained usable. |
| A-19 · Data failure | PASS | A temporary foreign key blocked deletion at the profile step. The endpoint returned HTTP 500 with `step=data`. Profile and prayer fingerprints, login, usage and session state matched their earlier values. No audit event appeared. Releasing the hold allowed a successful retry. |
| A-20 · Auth failure and re-entry | PASS | A separate hold blocked only the test Auth identity. The endpoint returned HTTP 500 with `step=auth` after the profile and prayer were removed. Login and usage remained. A fresh client signed in again, confirmed the profile was still absent, and completed deletion without onboarding. Both sessions then failed. The earlier mobile browser run tested relaunch with simulated responses. The signed iPhone check remains open. |
| A-21 · Family ownership | PASS | Removing a non-owner kept the household intact. A different household transferred to its adult member. Deleting the sole owner removed the third household. Two pending seats fell to zero and pending reviews fell from five to two. The two remaining accounts were then deleted through the same endpoint. |

The [test client](../staging-deletion/exercise.ts) checked all responses against the expected HTTP and database state. Supabase gateway records confirm seven successful deletions, nine rejected calls including the separately revoked session, and the two intended failures. All eight post-deletion user lookups returned HTTP 403 and all eight refresh attempts returned HTTP 400. All eight attempts to call deletion with those retained tokens returned HTTP 401. The ninth HTTP 401 came from revoking one session before deleting its account.

The [Family verifier](../staging-deletion/households.ts) created the three households through the existing helper functions using transaction-local SQL role claims for setup. It compared stable household, membership, invitation, walk, child, review, profile, prayer and usage fields using fingerprints in memory. Mutable ownership and attribution fields were checked separately. The test retained no underlying personal records in the receipt.

## What persists after deletion

The deliberately expired, ineligible purchase fixture remained associated with its original pseudonymous account ID. The ledger retained original and current transaction IDs, product, status, environment, eligibility and observed, signed and expiry timestamps. The successor stayed on free access. The operator removed these synthetic records after the assertions. A real retention and disposal policy remains a release decision.

There were eight application audit events for seven deleted accounts. Retrying after the Auth failure invoked the already successful data step again. Audit events therefore cannot be used as a unique-account count. Further review is needed for media, activity triggers and unconstrained shared references outside this staging fixture.

## Isolation and cleanup

- The staging dashboard showed an empty user list, no Auth hooks and seven disabled security email switches. Only auto-confirmed `@example.invalid` identities were created. Passwords stayed in memory. No user password, repository secret or production credential was required.
- The [initial attempt](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48595896252) stopped before creating the first user. The generated password exceeded the provider's 72-character limit. A [regression test](../staging-deletion/credentials.test.mjs) now checks the shorter generator. The clean retry ran from 16:43:20 to 16:43:40 UTC.
- The temporary launcher authenticated a short-lived GitHub workflow identity and atomically claimed one approved revision. It accepted no caller-selected identities or database operations. The two API packages matched the five deployed source files. [The database workflow](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48595204468) qualified both temporary migrations on an isolated PostgreSQL instance.
- The operator launcher was replaced with a credential-free HTTP 410 response behind gateway JWT verification. Its workflow, permission to request an identity token and request file were [removed](https://github.com/rodriguezdiego326-max/the-way-app/commit/02848a9ee72919a6a919b6e3a1ece6ee89c65efe). The temporary table and both foreign keys were removed. The restricted staging deletion endpoint remains available only to designated fixtures.
- At 16:45:23 UTC a separate read found no users, identities, sessions, active refresh tokens, test audit events, profiles, new application rows, seats, reviews or ledger records. No scheduler was active. The earlier nine security advisor warnings and five performance warnings remained unchanged.

## Locked iPhone build

The new [manual Codemagic workflow](../../../codemagic.yaml) is `solapath-ios-staging-recovery`. It uses the proposed separate identifier `com.rfgforge.solapath.staging`, an isolated storage prefix and a restricted network policy. The client rejects signups and non-fixture identities. Both checkout flags, push registration and automatic publishing are disabled. The workflow retains a verified internal-only IPA locally. It has no automatic TestFlight upload.

The [web checks](../../../scripts/build-staging-ios.mjs) and [native checks](../../../scripts/verify-staging-ios.py) were tested offline. The next build number is selected at build time, with a floor of 282. No number was reserved. Build 281 remains the last confirmed signed internal build.

Before signing, verify the separate App Store Connect record and App Store distribution profile, and supply its numeric app ID and the staging publishable key through the dedicated Codemagic group `solapath_staging_ios_client`. The fields are `SOLAPATH_STAGING_APPLE_ID` and `SOLAPATH_STAGING_PUBLISHABLE_KEY`. No signing key or Supabase service credential belongs in the app. A physical-device run needs a fresh, dedicated test identity. Confirm cancellation, typed confirmation, interrupted deletion, re-entry and sign-out in both languages. Keep the existing production app and its stored session separate.
