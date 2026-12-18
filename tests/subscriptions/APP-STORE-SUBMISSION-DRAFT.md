# SOLAPATH — App Store subscription submission preparation
Status: INTERNAL DRAFT ONLY. Not submitted. Do not claim launch readiness or use the locked Build 278 for a public subscription submission.

Current execution order and evidence: [Subscription launch checklist](SUBSCRIPTION-LAUNCH-CHECKLIST.md). Apple support-case closure is not a release criterion; verified purchase, restore and entitlement behavior are required regardless of case status.

December 15 authenticated readback: Paid Apps Agreement, bank account and U.S. tax form are Active. The four products and membership group remain Prepare for Submission. All four show only English (U.S.) localization and an unfilled review screenshot upload slot. Apple multiseat purchases and Apple Business/School purchase channels are enabled; reconcile these with the intended launch scope before submission. Do not treat SOLAPATH's two-adult household implementation as verification of Apple's distinct multiseat purchases. No App Store settings were changed. See [sanitized current configuration evidence](evidence/APPLE-LAUNCH-READBACK-2026-12-15.json). These observations supersede assumptions in older drafts, not the requirement to verify the final customer-facing terms.
## English and Spanish listing drafts

[App name, subtitle, promotional text, keywords and description](app-store-listing.draft.json) are review copy for the proposed subscription version. The Spanish draft uses the Mexico locale as a working choice for U.S. Spanish review. It does not change territories or App Store Connect. Confirm the actual locales, licensed content, approved features and renewal terms before using the copy. Hold both descriptions until the advertised benefits work on the signed build. Leave out any unapproved product or benefit.

The [listing tests](../../scripts/test-apple-sandbox.mjs) count keyword bytes in UTF-8 and check the text fields against Apple’s [app information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information) and [platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information). They also check for shared usage limits, automatic renewal, account deletion guidance and the policy links. Approval of these fields is still pending.

## Product metadata draft
All prices must be read from StoreKit / App Store Connect per storefront, not hardcoded. The four product IDs are existing development references; review final availability before submission.
| Product ID | English display name | Spanish display name | English description | Spanish description |
|---|---|---|---|---|
| com.rfgforge.solapath.plus.monthly | Personal Plus Monthly | Personal Plus mensual | Personalized discipleship and Bible study | Discipulado y estudio bíblico a tu medida |
| com.rfgforge.solapath.plus.annual | Personal Plus Yearly | Personal Plus anual | Personalized discipleship and Bible study | Discipulado y estudio bíblico a tu medida |
| com.rfgforge.solapath.family.monthly | Family Monthly | Familia mensual | Personal Plus and shared family discipleship. | Personal Plus y discipulado en familia |
| com.rfgforge.solapath.family.annual | Family Yearly | Familia anual | Personal Plus and shared family discipleship. | Personal Plus y discipulado en familia |

The second adult allocation must be verified end to end before advertising it. Do not promise unlimited AI usage, unlicensed translations, or live translation as a membership benefit. Disclose actual caps before purchase. Trial duration, eligibility, post-trial price, billing interval and auto-renewal terms must match StoreKit's verified offer for that customer; do not imply every product includes a trial.
## December 18 preparation check

- The offline test checks all four regular product IDs, both billing periods and both languages against [Apple’s product field limits](https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/in-app-purchase-information/). It allows 2–30 characters per name and up to 45 per description. This table is a draft. Verify the actual localized fields in App Store Connect before review.
- Capture four review screenshots from a functioning customer candidate. Select Monthly for the two monthly IDs and Yearly for the two annual IDs. Show the matching plan, price, renewal interval, and only an eligible offer. Exclude diagnostics, real account details, and paused checkout screens. Compare both languages against the Apple sheet before release.
- [Privacy](https://solapath.app/privacy), [Terms](https://solapath.app/terms), [Support](https://solapath.app/support) and [data deletion](https://solapath.app/delete-data) opened in a desktop browser. The visible pages lacked subscription-specific guidance. Review transaction data use and retention, renewal and cancellation, restore steps and the distinction between deleting an account and canceling Apple billing before launch. Verify in-app links on the signed build. No website edits or submission.

## Proposed support copy for the enabled app

Hold for review until the signed customer build and the public support path are verified. The labels below correspond to the regular Membership screen. Keep test accounts, staging instructions and individual receipts out of public examples.

### English

**Apple shows an active subscription, but my plan says Free.** Sign in to the SOLAPATH account you used when you subscribed. Check that your iPhone is using the same Apple Account for purchases. Open Membership and tap **Check receipts**. If the plan is still missing, tap **Restore purchases**. Apple may ask you to sign in. If a payment is pending or your plan still looks wrong, check **Manage Apple subscriptions** and contact [SOLAPATH Support](https://solapath.app/support). Avoid buying again. Never send your password or verification code.

**How do I stop renewal?** In Membership, tap **Manage Apple subscriptions**, select SOLAPATH and check the renewal date. To stop renewal, cancel through Apple. You can also use [Apple’s cancellation instructions](https://support.apple.com/en-us/118428). Deleting your SOLAPATH account leaves Apple billing in place. You can delete your account without waiting for a subscription to expire.

**Can I request a refund?** Tap **Request an Apple refund** in Membership and follow [Apple’s refund instructions](https://support.apple.com/118223). Apple reviews the request. To stop future renewals, check your subscription separately.

### Español

**Apple muestra una suscripción activa, pero mi plan aparece como Gratis.** Inicia sesión en la cuenta de SOLAPATH que usaste al suscribirte. Comprueba que las compras del iPhone estén vinculadas a la misma cuenta de Apple. Abre Membresía y toca **Verificar recibos**. Si aún no aparece tu plan, toca **Restaurar compras**. Es posible que Apple te pida iniciar sesión. Si tienes un pago pendiente o tu plan sigue sin aparecer, revisa **Administrar suscripciones de Apple** y contacta al [equipo de soporte de SOLAPATH](https://solapath.app/support). Evita volver a comprar. Nunca envíes tu contraseña ni tu código de verificación.

**¿Cómo detengo la renovación?** En Membresía, toca **Administrar suscripciones de Apple**, selecciona SOLAPATH y revisa la fecha de renovación. Para detener la renovación, cancela la suscripción con Apple. También puedes seguir las [instrucciones de Apple](https://support.apple.com/118428). Eliminar tu cuenta de SOLAPATH no cancela la suscripción de Apple. Puedes eliminar tu cuenta sin esperar a que venza la suscripción.

**¿Puedo solicitar un reembolso?** En Membresía, toca **Solicitar un reembolso a Apple** y sigue las [instrucciones de Apple](https://support.apple.com/118223). Apple revisará tu solicitud. Para detener las próximas renovaciones, revisa la suscripción por separado.

## Review before publishing

- Cross-check the [restore instructions](https://support.apple.com/en-us/108096) and button names on a signed build. Check the support route without requiring a purchase.
- Match the disclosure to the deployed fields for account binding, signed purchase and renewal evidence, and refund records. Confirm which records remain after deletion, why, for how long and who handles requests. Use the approved retention decisions before adding any retention promise.
- Verify that the pricing and trial terms shown for the selected period match the purchase sheet. Confirm the approved paid features, usage caps and household rules before publishing claims.

## Draft release notes (after validation)
English: Optional memberships bring together personalized discipleship, advanced study, and family discipleship tools. Review your plan and manage purchases in Membership. Bible reading, personal prayer and access to your existing data remain available.
Spanish: Las membresías opcionales reúnen herramientas de discipulado personalizado, estudio avanzado y discipulado familiar. Consulta tu plan y administra tus compras en Membresía. La lectura bíblica, la oración personal y el acceso a tus datos existentes siguen disponibles.
## Draft reviewer instructions (future enabled, approved candidate only)
1. Sign in with the primary review account supplied in the App Review sign-in fields. On Today, tap the circular initial in the upper right, then Membership. In Spanish, follow Hoy → your initial → Membresía.
2. Select Monthly or Yearly. Compare Personal Plus and Family. The price and renewal interval come from Apple. The daily allowance applies to Ask and AI responses to reflections together.
3. Complete a Sandbox purchase and return to Membership. Verify the paid plan. In Ask, try Deep study, then reopen Membership to see the remaining allowance. Declining the AI permission should still allow Bible reading and personal prayer.
4. On the same SOLAPATH and Apple accounts, use Check receipts and Restore purchases to recover the existing purchase. Do not buy it again. Manage Apple subscriptions opens Apple’s subscription controls.
5. For the Family review, use the separate prequalified adult account supplied privately. The purchaser invites the adult and the adult accepts. Verify shared access, then revoke it. A shared adult’s own paid plan can still read Free. Use only synthetic household data.
6. Find account controls under You → Privacy & Data. Use the separate disposable review account for deletion. Deletion does not cancel Apple renewal.

**Before pasting the notes** verify all paths on the submitted build, supply the separate accounts through App Store Connect, and remove any unavailable step. Never commit sign-in details or transaction proofs.

## Public page follow-up

On December 18 the desktop support page linked to the signed-out deletion instructions. The email action had the expected subject. Terms, Privacy and the return link to Support opened correctly. No email was sent. The visible pages still did not explain billing or purchase restoration. No web copy was changed.

| Page | Change to review before release |
|---|---|
| Support | Add the bilingual recovery guidance above and a signed-out channel for billing support. The current general feedback path requires app access. |
| Terms | Explain renewal, cancellation, price and trial eligibility for the final offering. Verify the applicable license agreement link. |
| Privacy | Describe account-linked transaction evidence, renewal notifications, daily counters, adult reviews and deletion exceptions after retention decisions. Reconcile the existing minimal-audit statement with the actual billing records. |
| Delete data | Explain that deleting a SOLAPATH account leaves Apple renewal in place. Keep the deletion path available independently of cancellation. Confirm the stated processing period and backup treatment. |

## Submission checklist — not yet completed
- New app version, subscription group and intended initial subscriptions in same draft; first subscription review requirement: https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase
- Review current guidelines including subscription disclosures, access and restoration: https://developer.apple.com/app-store/review/guidelines/
- Actual final localized product metadata, review screenshots from functioning build, secure reviewer credentials, privacy labels, commercial content clearance, terms and support URLs, territories and pricing.
- Use Apple DTS case 24014448 as diagnostic support; demonstrate genuine sandbox transaction and signed notification processing, including lifecycle regression. A support-case status or a TEST notification alone cannot qualify checkout. Do not represent Build 278 as successful checkout evidence.
- Production deployment, final security approval, physical-device tests, release approval, monitoring and rollback must be verified before public distribution.
