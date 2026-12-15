# SOLAPATH — App Store subscription submission preparation
Status: INTERNAL DRAFT ONLY. Not submitted. Do not claim launch readiness or use the locked Build 278 for a public subscription submission.

Current execution order and evidence: [Subscription launch checklist](SUBSCRIPTION-LAUNCH-CHECKLIST.md). Apple support-case closure is not a release criterion; verified purchase, restore and entitlement behavior are required regardless of case status.

December 15 authenticated readback: Paid Apps Agreement, bank account and U.S. tax form are Active. The four products and membership group remain Prepare for Submission. All four show only English (U.S.) localization and an unfilled review screenshot upload slot. Apple multiseat purchases and Apple Business/School purchase channels are enabled; reconcile these with the intended launch scope before submission. Do not treat SOLAPATH's two-adult household implementation as verification of Apple's distinct multiseat purchases. No App Store settings were changed. See [sanitized current configuration evidence](evidence/APPLE-LAUNCH-READBACK-2026-12-15.json). These observations supersede assumptions in older drafts, not the requirement to verify the final customer-facing terms.
## Product metadata draft
All prices must be read from StoreKit / App Store Connect per storefront, not hardcoded. The four product IDs are existing development references; review final availability before submission.
| Product ID | English display name | Spanish display name | English description | Spanish description |
|---|---|---|---|---|
| com.rfgforge.solapath.plus.monthly | Personal Plus Monthly | Personal Plus mensual | Personalized discipleship and advanced study tools. | Discipulado personalizado y herramientas avanzadas de estudio. |
| com.rfgforge.solapath.plus.annual | Personal Plus Yearly | Personal Plus anual | Personalized discipleship and advanced study tools. | Discipulado personalizado y herramientas avanzadas de estudio. |
| com.rfgforge.solapath.family.monthly | Family Monthly | Familia mensual | Personal Plus and shared family discipleship. | Personal Plus y discipulado familiar compartido. |
| com.rfgforge.solapath.family.annual | Family Yearly | Familia anual | Personal Plus and shared family discipleship. | Personal Plus y discipulado familiar compartido. |

The second adult allocation must be verified end to end before advertising it. Do not promise unlimited AI usage, unlicensed translations, or live translation as a membership benefit. Disclose actual caps before purchase. Trial duration, eligibility, post-trial price, billing interval and auto-renewal terms must match StoreKit's verified offer for that customer; do not imply every product includes a trial.
## Draft release notes (after validation)
English: Optional memberships bring together personalized discipleship, advanced study, and family discipleship tools. Review your plan and manage purchases in Membership. Bible reading, personal prayer and access to your existing data remain available.
Spanish: Las membresías opcionales reúnen herramientas de discipulado personalizado, estudio avanzado y discipulado familiar. Consulta tu plan y administra tus compras en Membresía. La lectura bíblica, la oración personal y el acceso a tus datos existentes siguen disponibles.
## Draft reviewer instructions (future enabled, approved candidate only)
1. Sign in with the dedicated review account provided securely in App Store Connect (not a real user's account).
2. Profile > Membership. Review localized plan benefits, current Apple prices and subscription terms. Use Apple sandbox checkout and restore.
3. Verify active access, pending/cancelled purchase behavior and restoration. Manage subscriptions via Apple's system interface.
4. For the Family plan, use dedicated eligible test household accounts to verify one additional seat, invitation acceptance and revocation; never use real children's data.
5. Bible, prayer, existing data and church role permissions remain independent of personal subscription status.
6. Review privacy policy, terms, subscription management and deletion path. No live payment data, real user records, test passwords or secret keys in this repository.
## Submission checklist — not yet completed
- New app version, subscription group and intended initial subscriptions in same draft; first subscription review requirement: https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase
- Review current guidelines including subscription disclosures, access and restoration: https://developer.apple.com/app-store/review/guidelines/
- Actual final localized product metadata, review screenshots from functioning build, secure reviewer credentials, privacy labels, commercial content clearance, terms and support URLs, territories and pricing.
- Use Apple DTS case 24014448 as diagnostic support; demonstrate genuine sandbox transaction and signed notification processing, including lifecycle regression. A support-case status or a TEST notification alone cannot qualify checkout. Do not represent Build 278 as successful checkout evidence.
- Production deployment, final security approval, physical-device tests, release approval, monitoring and rollback must be verified before public distribution.
