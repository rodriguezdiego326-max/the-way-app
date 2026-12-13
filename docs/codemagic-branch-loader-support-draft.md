# Codemagic support report — submitted as ticket #25282

Destination: Codemagic in-app support (Contact us). The owner explicitly authorized sending with “Yes” on December 13, 2026. Submitted once; the UI confirmed “Your request form has been received” and Ticket #25282. Follow-up goes to the existing account email. Signing remains blocked pending resolution.

Subject: Branch loader prevents starting an internal SOLAPATH iOS build

Hello Codemagic Support,

The Start new build dialog for app 6a873baf8b77c8db0eea5054 cannot load its branch list. It shows “Oh no! Looks like something broke down. Errors such as this one are automatically reported back to us. We'll look into it and make sure it doesn't happen again. Please refresh the page to check if the issue has been resolved.”

This happened on December 13, 2026, around 7 a.m. Central, including after one refresh/retry, and remained reproducible around 1:14 p.m. Central. Existing build overview 6b1e7ab2dbc5e1154479a5e5 loads normally. Repository: rodriguezdiego326-max/the-way-app. Intended branch: codex/a17-email-history-export; workflow: solapath-ios-staging-export. We cancelled the dialog and did not start a build with the stale branch selection.

Could you investigate the branch-loader failure so we can start the reviewed internal-only staging IPA build? Please do not change repository access, signing credentials, billing, or distribution settings without asking us first.

Thank you.

No credentials, synthetic account identifiers, export files or customer data are included. This draft is a support request, not authorization for a provider configuration change.
