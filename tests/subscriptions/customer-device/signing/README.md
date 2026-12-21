# SOLAPATH isolated owner-only customer signing and delivery candidate

This is a manually invoked **Staging-only** lane on
`codex/solapath-customer-device-startup-365-review`. It is not authorization,
a build reservation, evidence of physical qualification, or a production
release. The regular app and all checkout/provider/Family-write paths stay
locked. No administrator token, password, or IPA is a workflow artifact.

1. Independently capture fresh, complete read-only Apple inventory through the
   existing credential integration. Require exact Staging app, existing sole
   owner group and one existing tester, auto-distribution off; latest valid
   internal assigned Staging build 364 and no pending or existing 365 upload.
   A drifted inventory or number needs a new review, never auto-increment.
2. Only after that evidence, provision exactly two disposable synthetic fixture
   identities and one household in existing Staging V2 with exact server marker,
   immutable Auth creation times, IDs and profile readbacks. Independently
   review the actual customer handlers, all three scoped routes with platform
   JWT verification, exact handler and scope hashes, and cleanup ownership.
   Select only the CORS-aware `staging-device-route.ts.template`; use the
   signed-Auth `fixture-binding.mjs` verifier for exact timestamps and
   household readback. Older POST-only template deliberately denies all.
   Live native OPTIONS and signed request checks must pass on the actual gateway.
   Release, commerce, real providers, Family writes, pending Auth and closure
   leases must be off/zero. No real accounts, customer passwords, or service
   key may appear in build inputs. If any evidence is unavailable, do not run.
3. Bind exact commit and tree, fresh Apple inventory digest, compact fixture
   binding and receipt (base64 encoded JSON, not authentication), their SHA-256
   digests, exact verified Staging public key, and separately approved
   `owner-only-staging-365-one-attempt-25min` activation. Receipt freshness max
   10 minutes at activation; CORS-bound fixture lifetime max 2 hours with at least 30
   minutes left at activation; no modification of source or manual reruns.
4. The manual Codemagic workflow caps the M2 run at 25 minutes; it has no
   triggering, publishing or distributable IPA artifact. It checks all
   evidence, performs another live Apple GET-only inventory check, verifies
   actual public key origin with invalid control, builds the exact guarded web
   bytes, syncs iOS, and prepares the candidate. Compile unsigned arm64
   device app first, verify identity, resources, local recorder privacy
   manifest and Scripture assets; use the existing App Store distribution
   profile and internal-only local export options; no automatic build/version
   change. Compare the signed local IPA against the same-run unsigned
   resources (including all bundled privacy manifests), signature, team,
   profile, entitlement, architecture, bundle and exact build number.
5. Re-read the exact Apple inventory immediately before initiating the upload.
   Exclusive upload journal precedes one CLI invocation. Never retry an
   ambiguous or failed attempt; perform bounded read-only reconciliation.
   Only a fresh matching processed INTERNAL_ONLY candidate with matching
   upload record is eligible for one exact existing-owner-group relationship
   POST, preceded by a separate journal and fresh inventory. Confirm assigned
   and IN_BETA_TESTING before claiming owner availability. On timeout, inspect
   read-only evidence; no automatic retry, new groups or individual testers.
6. Physical iPhone checks begin only after owner-only availability is observed
   and the scoped route window remains active. Clean all temporary fixture
   identities and restore the three routes to their reviewed deny-all states.
   Independently verify original four-account baseline and release flags.

The recorder manifest declares only the app-container file timestamp reason
(C617.1) used by the local original-audio integrity cache. This is not an
audit of all SDK privacy reasons, app data collection, App Store disclosures
or production rights. Those remain independently reviewed launch gates.

A distinct manual `solapath-staging-customer-inventory-read-only` lane is
provided for the independent Apple GET-only receipt if direct authorized
access is unavailable. It has a separate 5-minute M2 cap, no signing or
publishing, and requires separate authorization. **Do not run from the
prior consumed API-only allowance.** Only a redacted inventory digest,
source/tree, observed time and build/audience metadata may be retained.
