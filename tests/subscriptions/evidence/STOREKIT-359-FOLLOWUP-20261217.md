# StoreKit follow-up for FB25926960

Draft for review. No submission made.

## TestFlight Restore fails when calling AppStore.sync()

SOLAPATH 0.3.1 (359), internal TestFlight, com.rfgforge.solapath. Related DTS case 24014448.

On December 17, 2026 at approximately 5:26 p.m. Central (23:26 UTC), the tester tapped Restore Sandbox purchases on an iPhone. The tester confirmed that Apple presented a sign-in prompt during Restore. We have no confirmation of the sign-in outcome. The app displayed “Apple restore failed. (SKInternalErrorDomain:21)”. The screen continued to show Free with new purchases paused.

Build 358 previously completed a read of current entitlements and unfinished transactions without finding an eligible Sandbox transaction. Its separate Restore action stopped during AppTransaction.refresh() with SKInternalErrorDomain:14 before it reached sync. The tester reported Media & Purchases signed in and the Developer Sandbox Apple Account signed out during that earlier test.

Build 359 removes that app receipt refresh from Restore. After a session and status check, an explicit button tap calls AppStore.sync() on the main actor. The app then enumerates current and unfinished transactions, filtering for verified Sandbox purchases matching the product and account. The native Restore operation returned error 21. No signed transaction reached the test verification service during the observation window. No purchase is required to reproduce the action.

Could the StoreKit team check for a sync failure at that time and advise which device logs or diagnostic profile would distinguish an authentication problem from a sync service failure? Please let us know whether a paired test with an explicit Sandbox Apple Account would help.
