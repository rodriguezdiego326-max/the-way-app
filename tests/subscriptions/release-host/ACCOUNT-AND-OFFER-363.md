# SOLAPATH · December 19 account and purchase checks

[Candidate source](https://github.com/rodriguezdiego326-max/the-way-app/tree/5e8d83f013387b7b5a97774d257b958483f70558) · No deployment or Apple changes · Keep public checkout paused.

## 2 · Ask counters

The aggregate check at 9:32 a.m. Central found five rows linked to existing profiles and one row with the fixed value `anonymous` last refreshed more than 30 days earlier. The six balances and refill times were valid. No other endpoint or unresolved identifier was present. The Staging table was empty. The origin and eventual retention of the anonymous entry are still undecided.

- Use [the preservation check](ask-rate-preserve-readiness.sql) for existing regular data. [The all-account check](ask-rate-compatibility.sql) intentionally continues to reject an anonymous record. Neither check authorizes installation.
- [The rehearsal](ask-rate-preserve.sql) keeps IDs, balances and timestamps. It increases token precision and adds a generated profile reference with cascading cleanup. The anonymous record remains unassigned. A new-write constraint excludes it from service inserts and updates, including attempts to recreate it. This constraint remains unvalidated for existing rows while the exception exists. The 30-day threshold is a conservative test boundary, not a deletion schedule.
- [Six synthetic counters](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50504937795) retained their values across apply and rollback. Unknown identifiers, missing owners, recent anonymous activity, other endpoints, null tokens and invalid balances were refused. The [repeat run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50505364049) checked that the read-only classification also flags those inputs.
- Before applying any change, reconcile other writers, hosted grants, request timing, existing policies, backup behavior and the required table lock. A two-decimal rollback after new six-decimal writes could lose precision. Keep live data intact until an approved rollback can preserve it. Confirm commercial permission, provider handling and actual account limits separately.

## 3 · Shared Family access

The [customer service test](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50505071679) used real local Auth sessions, a temporary database, simulated paid periods and a stubbed AI provider. The invited adult and purchaser responded concurrently. Removal succeeded and both accounts showed no remaining shared seat. A Spanish Deep Study attempt failed and private history was still available. Delayed actions on the old invitation could neither accept nor cancel its replacement. This was one concurrent ordering. The test made 64 Ask calls, 21 accepted, and checked an ended session separately.

At 9:31 a.m. Central, the separate Staging watch reported a matching Free projection, billing disabled, no new reviews and no expired leases. The existing review and quarantine totals stayed at three and six. External alert delivery and acknowledgment remain open.

## 4 · Export, erasure and recovery

The [customer closure exercise](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50504937795) began with three synthetic accounts and a separate anonymous counter. Both export paths and the full test deletion dependencies were present. Two closures removed only the corresponding counters. The remaining adult's balance and the unassigned entry were preserved.

[Actual PostgreSQL archive exercise](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50505279602) used a reduced local model of profiles, conversations, messages, Family seats, usage and counters. A private socket and synthetic records isolated the run. Restoring the older archive initially recreated the historical rows in quarantine. The test reconciled them with a separate local list of closures and the current profile list before considering the result usable. Missing and inconsistent closure evidence stopped the replay. An interrupted replay rolled back, and two retries matched the surviving state. The cluster, archive and journal were removed.

Do not use the local journal as a production deletion register. The exercise assumes a trustworthy current profile list, no new accounts between snapshots and a complete record of closures. Provider backups, device cleanup, durable independent storage, retention approval and hosted account deletion remain unverified.

## 6 · Purchase handoff

The candidate captures the selected product, localized renewal price, introductory eligibility, offer presence, free-trial status and free-trial duration. After the final StoreKit lookup it compares those fields again. A changed or missing quote stops before the sheet, clears the unsent review entry and uses the existing bilingual review message. The comparison does not validate paid introductory discount amounts, live storefront settings or the final Apple sheet.

[301 client tests and both unsigned builds](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50505071679) passed. [Swift checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50505364049) ran 100 quote comparisons and 78 group, product and period cases with stand-in metadata. The complete plugin was parsed, without linking the iOS SDK. App Store Connect required sign-in. No current prices, product localizations, agreements or screenshots were inferred from the older catalog.

### Reproduce in isolation

Use the pinned GitHub-hosted dependencies in the linked runs. Run these jobs independently. Neither script requires live credentials.

```sh
node --test tests/subscriptions/release-host/ask-rate-preserve.test.mjs
node tests/subscriptions/release-host/ask-recovery-archive.mjs
node tests/subscriptions/release-host/native-membership-quote.mjs
bash tests/subscriptions/release-host/ask-local-auth.sh ask
SOLAPATH_CUSTOMER_CLOSURE=1 SOLAPATH_COMBINED_TEST=1 SOLAPATH_RECOVERY_TEST=1 bash tests/subscriptions/release-host/ask-local-auth.sh export
```
