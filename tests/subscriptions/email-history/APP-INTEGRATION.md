# Full v9 email-record integration

The isolated staging entry selects dataExportEmailHistory, wrapping the unchanged v8 collector. Output adds communication_email_enrollments (2 dates) and communication_email_unsubscribe_tests (3 dates), giving 72 categories / 528 fields. A strict envelope accepts at most one stored row per category and preserves null/empty values. Secret/identity/extra fields, malformed calendar dates and invalid date order reject the whole file.

Auth identity is checked before and after collection; account changes and abort cancel all work. The existing total-row and 25 MiB serialized limits include both added categories. The device transport permits only the no-argument public RPC under an accepted bearer with a 16 KiB response cap. Production entry is unchanged.

26 offline test groups cover SQL/installation/runner and full app integration, including exact preservation of v8, malformed data, account isolation, abort/retry and 1,005-row collections. 30 UI/delivery checks cover English/Spanish selection, serialized equality, cancellation/retry and cleanup using simulated Share boundaries. The web build/typecheck and focused lint are separate checks; no physical-device claim.

The protected combined runner executes the actual v9 TypeScript collector, compares the five new dates exactly, then delegates the stripped prior output through the qualified preference and 69-category matchers. Expected prior fixture digest remains pinned before credentials are used. Standalone Run 119 does not qualify this integration; a new exact-source combined run is required.
