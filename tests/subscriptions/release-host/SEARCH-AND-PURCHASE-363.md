# SOLAPATH · December 19 · Search privacy, usage and checkout

[Candidate code](https://github.com/rodriguezdiego326-max/the-way-app/tree/278a33bd9d90b5117a8e62e9318b02d80b824447) · [Final seven jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50512905332) · [Isolated service and recovery tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50512617757) · [Privacy tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50512376066)

**Release remains on hold.** The changes are on a GitHub candidate branch. Hosted reads used aggregate counts and schema checks. No database write, deployment, signed build, Apple change or submission was part of this round. Build 363 is unchanged.

## 2 · Ask and Library

The owner-only Library preview previously retrieved twice and attempted to write the query to the retrieval log. The regular log contained zero rows at the check. The candidate uses a single set of search results, applies the source filter before composing answers and confidence, and removes the logging request. Search terms still go to the database for matching. No assumption is made about infrastructure logs.

The preview now requires a verified passage match or an exact verified title. A blocked lookup gives a retryable error. The source preview tests used synthetic records. A verified label does not establish permission for commercial use. The commercial source list remains unchanged.

### Permissions before deployment

A read-only check at 10:46 a.m. Central matched seven Staging components. The noncommercial retrieval cache is absent there. The regular service flagged client grants on six tables. All six had row security enabled. A table grant alone cannot establish which rows a caller can see. The endpoint field is required on both services. All six regular rate records used the expected endpoint.

The [isolated rehearsal](ask-access-rehearsal.test.mjs) used synthetic tables and policies. All six tables passed the revised permission checks after restricting service columns. Rolling back the transaction restored the prior privileges. The test retained data and policies and caught eight examples of extra grants. The [source inventory](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50512672819) identified compatibility work before any real permission change.

| Tables | Application dependency | Deployment condition |
| --- | --- | --- |
| library_sources, library_authors, source_chunks | Owner Library preview, diagnostics and development source administration | Replace direct reads with an authorized preview path or explicitly retire the relevant preview. Verify source rights independently. |
| ai_usage_log, audit_trail | Service diagnostics and audit views | Replace required reads with restricted summaries. Confirm an unavailable metric cannot look like a zero count. |
| rate_limit_buckets | Request accounting and development status tools | Preserve the historical anonymous entry pending a retention decision. Confirm all deployed writers and use an exact-precision recovery plan. |

A search of regular public and private stored function bodies found references to the usage and rate tables in delete_account_data. The search cannot cover dynamic references or external services. Keep the customer deletion and survivor tests in the migration plan.

## 3 · Plan changes

The local customer service made 78 Ask calls, with 33 accepted, and checked a revoked login separately. One buyer spent eight uses across Free and all four simulated products. A downgrade to a seven-use limit kept all eight uses recorded and showed zero remaining on both logins. English and Spanish requests were refused. An unrelated account retained both uses. Restore preserved the balance. The temporary limits are test values only.

At 10:46 a.m. Central the Staging watch was quiet with billing disabled. Live paid periods, independent adult review and external alert delivery and acknowledgment remain open.

## 4 · Deletion and recovery

The recovery test rereads the independent fixture journal on every retry. After an interruption, missing, truncated, duplicate, malformed and unconfirmed records each blocked file recovery. Restoring the complete journal allowed two retries with the surviving bytes intact. Both deleted owners remained excluded. The 782 privacy checks passed in the earlier isolated run. A durable deletion record, provider backup handling, full hosted deletion and signed device cleanup remain open.

## 6 · Apple checkout

Previously a failed native lookup could leave a purchase reminder before StoreKit received the request. The candidate clears only the initiating attempt when the native bridge confirms checkout never started. It keeps the reminder for an unknown result after handoff. The user must tap again to start another purchase.

The first Swift test fixture failed to compile. After correcting the fixture, all 14 simulated handoff paths, 388 offer comparisons, 78 identity and duration cases and 309 client tests passed. The type check and four unsigned configurations also passed. These simulations use stand-ins for Apple APIs. Verify the signed app, live offer terms, support, reviewer access and screenshots before submission.
