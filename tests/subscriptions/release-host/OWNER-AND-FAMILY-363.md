# SOLAPATH · December 19 · Owner access, Family checkout and recovery

[Candidate source](https://github.com/rodriguezdiego326-max/the-way-app/tree/7d8592ec06f72812cee53b9e4e4b6f5482debe6f) · [Combined qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50515474854) · [Earlier isolated storage and client checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50514904922)

**Keep the owner pilot disabled on hosted services.** The code and SQL are on a candidate branch. The database changes ran only on a disposable Supabase stack. No Apple transaction, paid build, live data change or public release occurred. The Build 363 renewal check remains scheduled for December 20 at 7:46 a.m. Central.

All eight final jobs passed. Both disposable Supabase stacks were removed. The release evidence uses the final candidate. Earlier runs had a fixture collision between a public title and a private marker, and an import that bypassed the test's shared client substitute. The corrected test compares every returned field and excludes two draft or unverified records. The final import uses the same shared client path as diagnostics. Some superseded jobs were still finishing at the time of this report.

## 2 · Ask and owner diagnostics

The [candidate SQL](owner-read-candidate.sql) checks the signed-in account, active owner role, second factor, current Auth session and account status. The public function runs with caller privileges. The restricted helper accepts one of four view names. It accepts no user IDs or free-form search strings. The service returns a bounded index of verified titles and topic tags or a usage summary for up to 500 attempts. It does not return passages, individual audit entries, per-request history, credentials or private notes.

In the opt-in client, exact-title and topic-tag matching happens on the device. This mode trades full-text matching for compatibility with the limited Staging catalog. It withholds unverified cost totals and raw activity. The existing build remains the default. The client rejects partial or unexpected results and discards responses after a login or token change. It does not fall back to a direct read after a denial.

The integrated run used real local Supabase Auth, PostgREST and a second factor. Guests, regular members and an owner without the second factor could not read the private views. Expired sessions and removed owners lost access. The owner could not read the six underlying tables directly. All 13 access and preview tests passed, including malformed results, login changes and unavailable metrics.

### Hosted inventory

[Read-only dependency check](owner-read-inventory.sql) · [Metadata compatibility check](owner-catalog-compatibility.sql)

| Check | Regular | Staging V2 |
| --- | ---: | ---: |
| Missing required tables or fields in the dependency check | 0 | 0 |
| Ask tables flagged for client privilege review | 6 | 0 |
| Active-session check installed | No | Yes |
| Owner read function installed | No | No |
| Verified titles within preview bounds | 42 | 0 |
| Titles with at least one matching-format tag | 36 | 0 |

These counts do not establish commercial permission. A table grant alone does not establish which rows a caller can access. The historical anonymous counter remains untouched.

### Before enabling the pilot

1. Review the session bridge, function ownership, schema exposure, statement limits and existing dependencies. Validate the read-only inventory against the target. Keep all existing grants intact during the compatibility review.
2. Test with disposable hosted accounts and synthetic content on Staging. Compare the default and pilot builds. Verify second-factor access, revocation, session expiry, source handling, empty and unavailable states and both languages.
3. Review the remaining direct development and administration readers before restricting any hosted grants. Decide whether the narrower preview and aggregate diagnostics meet support needs. Resolve source rights, provider handling and plan limits independently.
4. Only after approval, coordinate the server and app versions. The pilot build flag is `VITE_SOLAPATH_OWNER_READS=metadata-v1`. Keep it unset for the current build. Preserve the prior server permissions for old app versions until the replacement is verified. For rollback, revert the app flag while the old permissions remain available. Do not restore broad grants automatically.

## 3 and 6 · Access before Apple checkout

Membership compares the displayed tier and shared Family access with fresh status before and after checking unfinished transactions. If either changes, it stops before a purchase sheet or saved reminder, refreshes the plan and waits for another tap. Ordinary Ask use alone does not interrupt checkout. English and Spanish screen tests verified the notice, refreshed access and availability of Restore after sharing ended.

The service test exercised 78 requests with 33 accepted, plus a separate revoked session. The Staging watch was quiet at 11:12 a.m. Central with billing disabled.

All 316 client tests and 480 Swift cases passed. The client tests use simulated StoreKit responses. The 480 Swift cases cover product identity, billing intervals, offers and purchase handoff using stand-ins. Neither unsigned build validates a signed App Store transaction. Verified paid periods, external alert delivery and acknowledgment, App Store Connect terms, support and reviewer access remain open.

## 4 · Interrupted recovery

All 782 privacy tests passed. A temporary database and private storage buckets held only synthetic data. Changed backup bytes, an inconsistent partial table and damaged restored bytes each stopped a retry without silently overwriting the mismatch. After the fixture was repaired, two retries matched the surviving account and kept closed accounts out. A production deletion journal, real backup retention, hosted customer deletion and signed device cleanup remain open.
