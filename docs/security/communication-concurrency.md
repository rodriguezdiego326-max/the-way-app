# Build 215 concurrent database smoke tests

The isolated GitHub PostgreSQL fixture now also runs three separate two-connection races. It observes actual PostgreSQL wait events before asserting outcomes, uses fixed synthetic identities and does not send any messages.

1. Plain and branded email reservation for the same draft across languages: both enter different legacy controls, the shared guard serializes the second, only one commits.
2. Pause acquires its lock before a service claim: claim waits, returns no claim after pause commits; reserved attempt blocked and guard released.
3. Service claim acquires its lock before pause: pause waits, already claimed attempt remains attempting, further claims fail, outcome recording is allowed and unknown stays guarded.

These are bounded smoke tests, not exhaustive stress testing or an exactly-once provider guarantee. Real Supabase AAL2 session checks, concurrent consent changes, deadlock/lock ordering stress, provider reconciliation, privacy retention and native/device validation remain release gates. Existing production schema is unchanged.
