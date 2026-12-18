# StoreKit follow-up for FB25926960

Submitted to [FB25926960](https://feedbackassistant.apple.com/feedback/25926960) on December 17, 2026 at 6:02 p.m. Central. Feedback Assistant displayed the full text below as follow-up 5947242 under “You.” The case remained Open. No attachment was added.

## TestFlight Restore fails when calling AppStore.sync()

SOLAPATH 0.3.1, internal TestFlight, com.rfgforge.solapath. The requested build was 359. The screenshot does not display the build number. Related DTS case 24014448.

On December 17, 2026 at approximately 5:26 p.m. Central (23:26 UTC), the tester tapped Restore Sandbox purchases on an iPhone. Apple presented a sign-in prompt. The tester entered their Apple credentials and submitted the prompt. The tester did not cancel or dismiss it. After submission, the app displayed “Apple restore failed. (SKInternalErrorDomain:21)”. The screen continued to show Free with new purchases paused. We could not determine whether Apple completed authentication.

Build 358 previously completed a read of current entitlements and unfinished transactions without finding an eligible Sandbox transaction. Its separate Restore action stopped during AppTransaction.refresh() with SKInternalErrorDomain:14 before it reached sync. The tester reported Media & Purchases signed in and the Developer Sandbox Apple Account signed out during that earlier test.

Build 359 removes that app receipt refresh from Restore. After a session and status check, an explicit button tap calls AppStore.sync() on the main actor. The app reads current entitlements and unfinished transactions only if sync returns successfully. Both calls share one error handler. On iOS 16 and later, sync is the only throwing StoreKit operation in that handler’s scope. The displayed diagnostic preserves the error domain and number, but the installed UI does not distinguish a top-level error from an underlying cause or show StoreKit’s cancellation category. From 23:24 to 23:27 UTC, we observed six status-sized requests and no signed receipt submission to the test verifier. No purchase is required to reproduce the action.

Could the StoreKit team check the 23:26 UTC attempt for an authentication result and an AppStore.sync() failure? Which device logs or diagnostic profile would help distinguish where the operation stopped? Please let us know whether a paired test with an explicit Sandbox Apple Account would help.
