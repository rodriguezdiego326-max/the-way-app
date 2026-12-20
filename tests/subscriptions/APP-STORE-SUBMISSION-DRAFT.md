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

### December 18 product reconciliation

The [cross-check](release-host/store-review-checks.test.mjs) matches the historical group, four product IDs, durations, levels and both sets of review instructions. The browser requested a new login on December 18. Only Personal Plus Monthly had a recorded U.S. price in the December 15 evidence. The recorded $5.99 and one-week offer are historical observations. Eligibility was unverified. Keep those figures out of listing copy until the final storefront check.

The December 15 evidence listed Apple Business, Apple School Manager and multiseat purchasing for all four products. SOLAPATH currently tests a purchaser inviting one eligible adult. Verify the purchase channels separately using [Apple’s subscription settings](https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/auto-renewable-subscription-information/). For a household-only launch, the working recommendation is App Store sales only, subject to owner approval. No product setting was changed.

## December 19 U.S. price and benefits review

The [approved U.S. catalog](../../docs/subscription-launch.md) fixes the intended base prices. The [historical Apple readback](evidence/APPLE-LAUNCH-READBACK-2026-12-15.json) contains one matching price. Run `node tests/subscriptions/release-host/us-launch-catalog.mjs` from the repository root to compare the records. This offline check is separate from StoreKit. Keep the approved figures out of the app's checkout code.

| Product | Approved U.S. amount | December 15 Apple evidence | Final check |
| --- | ---: | --- | --- |
| Personal Plus monthly | $5.99 | $5.99, first week offered | Refresh price and individual eligibility |
| Personal Plus annual | $49.99 | Price missing | Confirm total annual charge |
| Family monthly | $9.99 | Price missing | Confirm monthly charge |
| Family annual | $89.99 | Price missing | Confirm total annual charge |

The seven-day duration in the launch specification is a proposed default. Verify the offer configuration, eligibility, renewal amount and first charge date on the signed sheet for each eligible product. Never infer a trial from a price. Recheck storefront changes, Spanish product metadata, the subscription group, agreements, payment details and distribution channels before submission.

The candidate describes Deep Study without presenting existing REACH tools as exclusive to a paid plan. Shared access needs a separate invitation after household membership and eligibility review. An adult with verified current sharing sees that a second purchase is unnecessary for these benefits. No entitlement, limit or price was changed by the copy update. Keep the reviewed description aligned with signed behavior.

### Scripture and study materials

The [reader comparison](SCRIPTURE-PROVENANCE.md) covers the historical WEB and Reina-Valera 1909 texts only. Preserve the edition labels, spelling and punctuation in Scripture quotes. See the publisher’s [WEB name and text notice](https://ebible.org/eng-web/copyright.htm) and [Reina-Valera 1909 notice](https://ebible.org/spaRV1909/copyright.htm). Keep generated commentary separate from quotations. No additional edition was added to either listing.

[Crossway’s current permissions](https://www.crossway.org/permissions/) restrict ESV AI use and distinguish noncommercial API access. Keep ESV outside this AI flow. [Lockman’s AI terms](https://www.lockman.org/permission-to-quote-copyright-trademark-information/) describe limited attributed answers to individual questions. Offline distribution, independent datasets and model development need separate assessment. No new NASB or NBLA integration is cleared here. Confirm access to an authorized source and the permitted uses before any change. Keep the existing commercial allowlist unchanged.

## Product review on the signed candidate

The [December 15 App Store Connect readback](evidence/APPLE-LAUNCH-READBACK-2026-12-15.json) identifies the following four products. These links lead to the regular app. Confirm that the current group and storefront still match before using them. On December 18, [automated Membership checks](../../scripts/test-membership-ui.mjs) exercised both languages for every row with a simulated catalog, a cancelled sheet and intercepted browser links. No live price or screenshot was collected.

| App Store Connect | Select in English | Select in Spanish | Signed sheet and screenshot |
| --- | --- | --- | --- |
| [6840272143](https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/6840272143) | Monthly → Personal Plus | Mensual → Personal Plus | Pending |
| [6840272973](https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/6840272973) | Yearly → Personal Plus | Anual → Personal Plus | Pending |
| [6840273137](https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/6840273137) | Monthly → Family | Mensual → Familia | Pending |
| [6840273488](https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/6840273488) | Yearly → Family | Anual → Familia | Pending |

1. Record the signed build, storefront, locale, product and observed time. Confirm that the displayed allowance and benefits are approved for that tier. Verify the price, currency, interval, renewal wording, trial eligibility and duration against the Apple sheet. A quote change must prompt a fresh review. Never use the fixture prices in the listing.
2. Leave Membership during a price check. Confirm that returning requires a fresh tap. On the next attempt, cancel the visible Apple sheet without buying and verify that Restore remains available. Confirm that the management, refund, license and privacy links open from the actual device. Verify that returning to Membership does not start checkout.
3. Save one appropriate review image per product from the enabled build with synthetic data only. Keep screenshots out of the repository. Match the image to the product ID above before attaching it in the authorized submission workflow. Check the Spanish product localization separately.
4. Record each discrepancy against its exact build and storefront. A disabled preview, a simulated purchase or the Build 363 Family Monthly grace test does not complete this table.

## Check private review captures

Use the signed regular app and the approved storefront. Open the relevant interval and show the actual offer, with its name, renewal period, localized price, renewal terms and purchase control readable. Stop before confirming payment. Exclude the owner test panel, account information, personal records, private notifications and credentials. Keep the original screenshots outside the repository.

Apple distinguishes [the review image for each purchase](https://developer.apple.com/help/app-store-connect/reference/in-app-purchases-and-subscriptions/in-app-purchase-information/) from the public listing. Check [current device dimensions](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) before upload. The internal check covers the medium and large Face ID and Dynamic Island iPhone sizes reviewed on December 19. Other supported formats or devices require a separate check.

For the proposed four-product set, name each PNG with its numeric Apple ID in the table above, such as `6840272143.png`. In a Python environment with Pillow, run `python tests/subscriptions/release-host/review_screens.py PRIVATE_FOLDER`. This reads files locally and prints only product IDs and review findings. Use a private Python environment with the pinned dependency in `tests/subscriptions/release-host/review-requirements.txt`. From `tests/subscriptions/release-host`, run `python -B -m unittest test_review_screens test_review_metadata test_review_public_metadata` for the 24 synthetic review checks. These checks are not a substitute for inspecting the actual signed app captures. No capture is included in the test files.

A zero exit means the files are ready for visual inspection. Confirm the signed build, product, language, terms and live price for each image against the selected App Store Connect product. Inspect all content for personal data. Record the visual review and Apple attachment status separately. A duplicate warning calls for visual comparison even when a single screen shows several offers. No file is uploaded by the checker.

## Proposed support copy for the enabled app

Hold for review until the signed customer build and the public support path are verified. The labels below correspond to the regular Membership screen. Keep test accounts, staging instructions and individual receipts out of public examples.

### English

**Apple shows an active subscription, but my plan says Free.** Sign in to the SOLAPATH account you used when you subscribed. Check that your iPhone is using the same Apple Account for purchases. Open Membership and tap **Check receipts**. If the plan is still missing, tap **Restore purchases**. Apple may ask you to sign in. If a payment is pending or your plan still looks wrong, check **Manage Apple subscriptions** and contact [SOLAPATH Support](https://solapath.app/support). Avoid buying again. Never send your password or verification code.

**Why did checkout stop when my daily limit changed?** Tap **Refresh plan details** in Membership and review your limit again. If SOLAPATH cannot confirm the limit you saw, it stops before the Apple purchase screen opens. Using one of your remaining requests on another device does not by itself change your daily limit.

**How do I stop renewal?** In Membership, tap **Manage Apple subscriptions**, select SOLAPATH and check the renewal date. To stop renewal, cancel through Apple. You can also use [Apple’s cancellation instructions](https://support.apple.com/en-us/118428). Deleting your SOLAPATH account leaves Apple billing in place. You can delete your account without waiting for a subscription to expire.

**Can I request a refund?** Tap **Request an Apple refund** in Membership and follow [Apple’s refund instructions](https://support.apple.com/118223). Apple reviews the request. To stop future renewals, check your subscription separately.

### Español

**Apple muestra una suscripción activa, pero mi plan aparece como Gratis.** Inicia sesión en la cuenta de SOLAPATH que usaste al suscribirte. Comprueba que las compras del iPhone estén vinculadas a la misma cuenta de Apple. Abre Membresía y toca **Verificar recibos**. Si aún no aparece tu plan, toca **Restaurar compras**. Es posible que Apple te pida iniciar sesión. Si tienes un pago pendiente o tu plan sigue sin aparecer, revisa **Administrar suscripciones de Apple** y contacta al [equipo de soporte de SOLAPATH](https://solapath.app/support). Evita volver a comprar. Nunca envíes tu contraseña ni tu código de verificación.

**¿Por qué se detuvo la compra al cambiar mi límite diario?** En Membresía, toca **Actualizar detalles de los planes** y revisa el límite. Si SOLAPATH no puede confirmar el límite que viste, detiene la compra antes de abrir la pantalla de Apple. Usar una consulta en otro dispositivo no cambia por sí solo el límite diario.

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
5. For the Family review, use the separate prequalified adult account supplied privately. If the accounts are not yet in the same household, join it first. Confirm both adults are eligible. The purchaser sends the separate plan invitation and the other adult accepts it. Verify shared access, then revoke it. Check the shared access line separately from the adult’s personal subscription. An adult without a separate purchase may see Free as their personal plan during sharing. Use only synthetic household data.
6. Find account controls under You → Privacy & Data. Use the separate disposable review account for deletion. Deletion does not cancel Apple renewal.

### Instrucciones en español para la revisión

1. Inicia sesión con la cuenta principal de revisión. En **Hoy**, toca tu inicial arriba a la derecha y abre **Membresía**.
2. Elige **Mensual** o **Anual** y compara **Personal Plus** con **Familia**. Comprueba el precio y el período que muestra Apple. Las consultas y las respuestas de IA a las reflexiones comparten un límite diario.
3. Completa una compra de prueba en el entorno Sandbox de Apple. Vuelve a **Membresía** y confirma el plan. Haz una consulta de estudio avanzado y revisa cuántas consultas quedan. Si rechazas el permiso para usar la IA, aún podrás leer la Biblia y orar.
4. Con las mismas cuentas de SOLAPATH y Apple, toca **Verificar recibos** y, si hace falta, **Restaurar compras**. No vuelvas a comprar el plan. **Administrar suscripciones de Apple** abre los controles de Apple.
5. Para probar Familia, usa las dos cuentas de revisión autorizadas. Si las cuentas aún no pertenecen al mismo hogar, únelas primero. Confirma la elegibilidad de ambos adultos. La persona que compró el plan envía otra invitación para compartirlo y el otro adulto la acepta. Comprueba el acceso compartido y luego retíralo. El plan personal del adulto puede seguir siendo gratuito mientras disfruta del acceso compartido. Usa solo datos ficticios.
6. En **Tú → Privacidad y datos**, usa la cuenta desechable de revisión para probar la eliminación. Eliminar la cuenta no cancela la renovación de Apple.

**Before pasting the notes** verify all paths on the submitted build, supply the separate accounts through App Store Connect, and remove any unavailable step. Never commit sign-in details or transaction proofs.

## Privacy and account help for review

Review the [App Store privacy worksheet and proposed deletion copy](APP-PRIVACY-REVIEW.md) against the signed release. Resolve the retention and return-to-service questions before posting either language.

These paragraphs are proposed website and reviewer copy. Confirm the signed app’s labels, enabled features and [retention decisions](A17-RETENTION-PROPOSALS-V5.md) before use. Add the approved retention periods, processing exceptions and contact method before publishing a policy. No public page was changed.

### English account help

**What does SOLAPATH keep about my membership?** We use Apple transaction references and plan changes to check your access and restore purchases. We count daily requests to show how much of your shared Ask and reflection allowance remains. If you use Family sharing, we record invitations, eligibility decisions and changes to shared access.

**Can I get my purchase back with a new account?** A new account with the same email won’t automatically restore the old purchase. Taking over a household doesn’t transfer the subscription either. For an active plan, contact [support](https://solapath.app/support) before deleting your account. Avoid buying again.

**Why did Ask stop after I changed a setting?** Ask checks AI permission and Memory before sending your question to the provider. If the check fails or a setting changes, check your remaining requests in Membership before resending. An attempt may already have counted. A request sent before you changed the setting cannot be recalled.

**How do I control AI processing?** Open **You → Privacy & Data → AI & My Data**. You can decline or withdraw permission and keep using features such as Bible reading. With your permission, SOLAPATH sends your question to OpenAI. If Memory is enabled, relevant details from your profile, memories, study, prayers or recent conversations may be included. Withdrawing permission leaves saved conversations and memories in place.

**Can I save a copy before I delete my account?** Open **Download My Data** in Privacy & Data and check the list of records included. If you sign in again while preparing your download, request a new export, even for the same account. Save your file somewhere private. Device recordings are separate. Any copies you save or share remain at their destination. **Delete All Memories** removes the saved memories for this account. **Delete My Account** is a separate action. If you want to stop renewal, cancel the subscription through Apple as well.

**Why did a screen close when I signed in again?** A new login, even to the same SOLAPATH account, starts a fresh private view. Before resending a question, check Chat History and your Membership balance. Check Family seats before repeating a change, and request a new export in Privacy & Data. A request already sent may still count or complete. A normal credential refresh does not reset these views. Do not buy again to recover an existing subscription.

**How do I review what SOLAPATH remembers?** Open **You → What SOLAPATH Remembers**. Use **Next** or **Previous** to browse 50 entries at a time. You can turn off or delete one memory. Deleting all memories applies to every page. If the list changes while you browse, reload it before trying again.

**What happens when I ask a follow-up?** With Memory off, include the details you want Ask to use in your new question. The app can carry forward the Bible references from the previous answer. With Memory on, Ask may include up to four recent messages. Turning off Memory leaves saved conversations in place.

**How can I ask about a saved prayer?** With Memory on, include a word from the prayer’s topic. For example, ask “How can I pray for patience?” A shared word can help find a saved prayer. A different word with the same meaning may miss it. To ask without using saved memories, turn Memory off before sending the question.

**What happens to audio sent for transcription?** If you choose cloud transcription, the service uses a temporary private copy. If cleanup is interrupted, the app can retry when you reopen it with the same account. Your recording on this device is separate.

**My question is in Chat History, but the answer never arrived. Did it count?** Saving the question alone does not use a request. If the service accepted it, the attempt can count even if the connection dropped. If you tapped **New Chat** or opened a saved chat in History, check the original chat for a late reply before sending the question again. If the saved chat does not open, the earlier request still may have counted. In **Membership**, tap **Refresh plan details** and look for **Ask and reflections today**. If the count is unavailable, try refreshing later. Sending the question again can use another request. Ask and AI responses to daily reflections share one limit per account. It resets at 00:00 UTC. If you were waiting at the reset, refresh the count. The new day’s balance cannot confirm whether yesterday’s question counted.

**What if my question or answer doesn’t save?** If SOLAPATH can’t confirm that it saved your question, check Chat History before sending it again. If the answer is visible with a save warning, copy it before leaving the chat. An older answer may open as saved text with sources unavailable. You can still copy it. This is not a newly generated answer. Archive hides a chat from your recent list. New Memory searches skip its title. You can still download the chat. Archiving does not remove a separate saved memory or recall information already sent. Delete removes the chat and its messages. If a change can’t be confirmed, reopen Chat History to check it.

**My profile was removed, but I can still sign in. What should I do?** Confirm deletion again with the same account to finish removing your sign-in. If the app recognizes the unfinished request when you reopen it, select **Review account deletion**. If the first setup screen appears instead, select **Account options** and then **Delete My Account**. This opens the confirmation screen. It does not submit a request. Avoid buying again. If you still can’t finish, contact [support](https://solapath.app/support).

**The app says my account was deleted. Why is there another step?** Select **Retry device cleanup** to finish clearing this device and signing out. This step won’t send another deletion request. Check any other device you used separately.

**What if deletion is already in progress?** Check the device where you started deleting the account. If the result is unclear, wait two minutes before trying again. The message alone does not confirm deletion. Deleting your SOLAPATH account does not cancel an Apple subscription.

**What if my Family eligibility review expires?** Shared access pauses if either adult’s review expires. Your own active Personal Plus subscription can still provide access. If sharing resumes, requests already used today still count. An accepted seat can resume when both approvals are current. To end that arrangement while your approval is expired, choose **Withdraw expired approval** and **Confirm withdrawal**. Sharing again requires a new invitation and acceptance. This does not cancel an Apple subscription.

**What happens to our Family household if I delete my account as the owner?** If another adult is already a member, that adult can take over the household and keep shared records, including family prayers. If no other adult has joined, deleting your account removes the household and its shared prayers. Another adult won’t inherit your private Ask chats. Shared paid access from your purchase ends. The Apple subscription stays with you. To stop renewal, cancel it through Apple.

**Can the person paying for Family see my Ask chats?** Your personal Ask history stays with your account. If the purchaser removes your Family access, you can still read your saved chats. Your available features and daily limit may change. Your download includes archived chats. Deleting a chat removes it from future downloads. It won’t erase copies you already saved.

### Ayuda en español

**¿Qué información guarda SOLAPATH sobre mi membresía?** Usamos las referencias de transacciones de Apple y los cambios de plan para verificar tu acceso y restaurar compras. Contamos las consultas diarias para mostrarte cuántas te quedan del límite que comparten Preguntar y las reflexiones. Si compartes el plan Familia, registramos las invitaciones, las decisiones de elegibilidad y los cambios de acceso.

**¿Recuperaré mi compra con una cuenta nueva?** Crear una cuenta con el mismo correo no restaura automáticamente la compra anterior. Asumir la administración del hogar tampoco transfiere la suscripción. Si tienes un plan activo, contacta a [soporte](https://solapath.app/support) antes de eliminar tu cuenta. Evita volver a comprar el plan.

**¿Por qué se detuvo mi consulta al cambiar un ajuste?** SOLAPATH verifica el permiso para usar IA y la opción Memoria antes de enviar tu pregunta al proveedor. Si falla la verificación o cambias un ajuste, revisa las consultas disponibles en Membresía antes de volver a enviarla. Es posible que el intento ya se haya contado. El cambio no puede anular el envío de una consulta que el proveedor ya recibió.

**¿Cómo controlo el uso de la IA?** Abre **Tú → Privacidad y datos → La IA y mis datos**. Puedes rechazar o retirar el permiso y seguir usando funciones como la lectura de la Biblia. Con tu permiso, SOLAPATH envía tu pregunta a OpenAI. Si activaste Memoria, se pueden incluir datos pertinentes de tu perfil, recuerdos, estudios, oraciones o conversaciones recientes. Al retirar el permiso se conservan las conversaciones y los recuerdos guardados.

**¿Puedo guardar una copia antes de eliminar mi cuenta?** En Privacidad y datos, abre **Descargar mis datos** y revisa qué registros se incluyen. Si vuelves a iniciar sesión mientras se prepara la descarga, solicita una nueva exportación, aunque uses la misma cuenta. Guarda el archivo en un lugar privado. Las grabaciones del dispositivo se manejan por separado. Las copias que guardes o compartas permanecerán en su destino. **Eliminar todos los recuerdos** borra los recuerdos guardados de esta cuenta. **Eliminar mi cuenta** es una acción distinta. Para detener la renovación, también debes cancelar la suscripción con Apple.

**¿Por qué se cerró una pantalla al volver a iniciar sesión?** Una nueva sesión, incluso en la misma cuenta de SOLAPATH, abre una nueva vista privada. Antes de reenviar una pregunta, revisa Historial y tu saldo en Membresía. Revisa los miembros de Familia antes de repetir un cambio y solicita una nueva exportación en Privacidad y datos. Una solicitud ya enviada aún podría contar o completarse. Una renovación normal de las credenciales no reinicia estas vistas. No vuelvas a comprar para recuperar una suscripción existente.

**¿Cómo reviso lo que SOLAPATH recuerda?** Abre **Tú → Lo que SOLAPATH recuerda**. Usa **Siguiente** o **Anterior** para ver hasta 50 recuerdos por página. Puedes desactivar o eliminar un recuerdo. Si eliminas todos los recuerdos, se borran los de todas las páginas. Si cambia la lista, vuelve a cargarla antes de intentarlo de nuevo.

**¿Qué ocurre si hago otra pregunta?** Si desactivas Memoria, incluye en tu nueva pregunta los detalles que quieras que use SOLAPATH. La aplicación puede conservar las referencias bíblicas de la respuesta anterior para esa consulta. Con Memoria activada, puede incluir hasta cuatro mensajes recientes. Desactivar Memoria conserva las conversaciones guardadas.

**¿Cómo pregunto por una oración guardada?** Con Memoria activada, incluye una palabra del tema de la oración. Por ejemplo, pregunta «¿Cómo puedo orar por paciencia?». Una palabra en común ayuda a encontrar la oración. Si usas un sinónimo, es posible que no aparezca. Para preguntar sin usar recuerdos guardados, desactiva Memoria antes de enviar la pregunta.

**¿Qué pasa con el audio que envío para transcribir?** Si eliges la transcripción en la nube, el servicio usa una copia privada temporal. Si se interrumpe la eliminación de esa copia, la aplicación puede volver a intentarlo cuando la abras con la misma cuenta. La grabación en tu dispositivo se guarda por separado.

**Veo mi pregunta en el Historial, pero no recibí la respuesta. ¿Se descontó una consulta?** Guardar la pregunta por sí solo no consume una consulta. Si el servicio la aceptó, puede contar aunque se haya interrumpido la conexión. Si tocaste **Nuevo chat** o abriste un chat guardado en el Historial, revisa si llegó la respuesta al chat original antes de reenviar la pregunta. Si el chat guardado no se abre, es posible que se haya descontado una consulta anterior. En **Membresía**, toca **Actualizar detalles de los planes** y busca **Consultas y reflexiones de hoy**. Si no aparece el recuento, vuelve a actualizarlo más tarde. Reenviar la pregunta puede consumir otra consulta. Las consultas y las respuestas de IA a las reflexiones diarias comparten un límite por cuenta. Se restablece a las 00:00 UTC. Si aún esperabas la respuesta a esa hora, actualiza el recuento. El saldo del nuevo día no confirma si se descontó la consulta de ayer.

**¿Qué hago si no se guarda mi pregunta o la respuesta?** Si SOLAPATH no puede confirmar que guardó la pregunta, revisa el Historial antes de volver a enviarla. Si ves la respuesta con un aviso de guardado, cópiala antes de salir del chat. Una respuesta anterior puede abrirse como texto guardado y sin fuentes disponibles. Aún puedes copiarla. No es una respuesta recién generada. Archivar oculta el chat de la lista de recientes. Las búsquedas nuevas de Memoria omiten su título. Aún puedes descargar el chat. Archivarlo no borra un recuerdo guardado por separado ni retira información que ya se envió. Eliminar borra el chat y sus mensajes. Si no se puede confirmar un cambio, vuelve a abrir el Historial para comprobarlo.

**Se eliminó mi perfil, pero todavía puedo iniciar sesión. ¿Qué hago?** Vuelve a confirmar la eliminación con la misma cuenta para terminar de eliminar tu acceso. Si al volver a abrir la aplicación aparece la solicitud pendiente, elige **Revisar la eliminación de la cuenta**. Si aparece la primera pantalla de configuración, elige **Opciones de cuenta** y luego **Eliminar mi cuenta**. Se abrirá la pantalla de confirmación sin enviar una solicitud. Evita comprar la suscripción otra vez. Si el problema continúa, [contacta con soporte](https://solapath.app/support).

**La aplicación dice que se eliminó mi cuenta. ¿Por qué falta otro paso?** Elige **Reintentar la limpieza del dispositivo** para terminar la limpieza y cerrar la sesión en este dispositivo. Este paso no enviará otra solicitud de eliminación. Revisa por separado los demás dispositivos que hayas usado.

**¿Qué hago si la eliminación ya está en curso?** Revisa el dispositivo donde empezaste a eliminar la cuenta. Si el resultado no está claro, espera dos minutos antes de volver a intentarlo. El aviso por sí solo no confirma la eliminación. Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple.

**¿Qué ocurre si vence la revisión de elegibilidad de Familia?** Se pausa el acceso compartido si vence la revisión de cualquiera de los dos adultos. Tu propia suscripción activa a Personal Plus puede seguir dándote acceso. Si se reanuda el acceso compartido, las consultas que usaste hoy siguen contando. Una plaza aceptada puede reactivarse cuando ambas aprobaciones estén vigentes. Para terminar el acuerdo mientras tu aprobación esté vencida, elige **Retirar aprobación vencida** y **Confirmar retiro**. Para volver a compartir el plan, se necesita otra invitación y hay que aceptarla. Esto no cancela una suscripción de Apple.

**¿Qué pasa con nuestro hogar si elimino mi cuenta como titular?** Si otro adulto ya forma parte del hogar, puede hacerse cargo de él y conservar los datos compartidos, incluidas las oraciones familiares. Si no se ha unido otro adulto, al eliminar tu cuenta también se eliminan el hogar y sus oraciones compartidas. Ningún otro adulto heredará tus chats privados de Ask. El acceso de pago que compartías con ese adulto termina. La suscripción de Apple sigue a tu nombre. Para detener la renovación, cancélala con Apple.

**¿Puede ver mis chats la persona que paga el plan Familia?** Tu historial personal sigue siendo privado. Si te quitan el acceso al plan Familia, puedes seguir leyendo tus conversaciones guardadas. Las funciones disponibles y el límite diario pueden cambiar. La descarga de tus datos incluye los chats archivados. Si eliminas un chat, ya no aparecerá en las descargas nuevas. Las copias que ya guardaste se conservan.

### Internal review on the signed build

| Check | Evidence to keep |
| --- | --- |
| Decline AI, then grant and withdraw on a synthetic account | English and Spanish status after relaunch. Check that declining preserves Bible access and that withdrawal prevents a further AI request. |
| Compare the actual download with its disclosure | Record the build, displayed scope and manifest version. The standard build uses version 3. Only the explicitly enabled version 9 includes the additional membership, notification, community and communication categories. |
| Return to Membership after the daily reset | Delay a synthetic daily-limit reply across 00:00 UTC. Confirm the message directs the reviewer to refresh. Record the two usage dates separately and verify there was no automatic resend. |
| Sign in again during a Family change | With test accounts, interrupt an invitation or eligibility request. A new login should see no confirmation from the previous login. If the request already left the device, refresh the seats to check the result before trying again. |
| Resume a paused Family check | Use a simulated bridge that returns a stale seat or receipt after the 15-second limit. Verify a new read is needed before showing that seat or finishing verification. Keep checkout paused. |
| Inspect a multilingual temporary file | In isolation, compare UTF-8 byte counts for the JSON and temporary file. A shortened or oversized copy must never open Share. Check cleanup and retry with a complete copy. Record counts and outcomes only. |
| Reopen a long chat while another session archives it | With a synthetic chat spanning two pages, hide it before the second page returns. Confirm no partial conversation opens. Use Chat History or Historial to refresh the list. |
| Sign back into the same account while checking receipts | With a simulated bridge, delay the first result until the new login. No old verification result should appear. Check that a fresh attempt works. A normal token refresh should preserve the original attempt. Do not make a purchase. |
| Replace a login without changing profiles | In a synthetic fixture close old Ask, Membership, Family and Privacy views and defer profile reads until the replacement identity check finishes. Check that a normal credential refresh preserves views, and a same-profile replacement does not drop the recording owner. Confirm actual native recording continuity separately on the signed candidate. Do not buy or change the Sandbox tester. |
| Finish an earlier screen action after a login replacement | In a synthetic fixture delay the guide save, translation save, profile read and Family or Circle activity navigation until a fresh login. The prior action must not change the new profile, navigate its screen, or release a new setup request. Old activity badges must be absent while the current login loads. Repeat on the same login to verify normal completion. An already dispatched save may still complete on its original account. On the signed candidate verify the actual screen behavior separately without purchasing or changing the grace tester. |
| Interrupt Today’s AI reflection and the privacy permission prompt | Use saved synthetic reflections on isolated accounts in both languages. Deny or abandon consent, double-tap, and replace the login during the prompt or response. Confirm no new permission or second metered request is dispatched by the retired operation. When a matching login and an explicitly permitted correction succeed, attach only the answer to the same saved row and body. Delete or edit the reflection before attachment: never recreate it or replace the edit. A lost write may have committed; do not automatically resubmit. Opening Today must not erase an older answer from a different passage or language. Verify actual UI, signed account isolation and remaining daily allowance separately; no new grace-tester purchase. |
| Interrupt a private Today check-in or edit | With synthetic accounts in both languages, hold the primary check-in and change the login; no follow-up reflection or Memory write may leave the retired operation. When the primary result is unknown, do not display Saved or automatically resend it. If the primary succeeded but an optional save failed, keep the success and explain the incomplete step. Turn Memory off before its optional write and verify it is skipped. Edit the same saved body from two sessions; a conflicting body or missing row must not be overwritten or recreated. Verify that a failed passage-lock read never enables a replacement, and that a known canonical walk conflict reads the winner rather than re-inserting. Check the actual rendered signed behavior separately; no test purchase or grace-tester change. |
| Interrupt a download and change accounts | No file or prior account data appears for the next user. Repeat with a replacement login to the same profile. Retry with the original account from a new export request. Retain only pass or fail and the version, never a personal export. |
| Turn off Memory in a second session | Repeat a question with synthetic context. Check that Ask omits earlier messages. Verify that a question about the previous verse still resolves in both languages. |
| Ask for help praying, then name a topic in each language | Use two synthetic prayers with different topics. Confirm no unrelated prayer title leaves the account. Repeat with Memory off. Verify the outgoing fields using test assertions, keeping only the result. |
| Reopen after an interrupted temporary file removal | Use synthetic audio on a separate test account. Confirm the other account cannot retry the removal. Verify cleanup after returning to the original account and confirm the local recording remains available. |
| Interrupt an Ask save on a disposable account | Confirm the draft or answer stays visible with the correct warning. Check that a second tap and Enter do not duplicate a request. Switch accounts while a reply is pending and verify no private text follows. |
| Start an Ask chat with a rejected first message | Verify that neither the title nor the question remains and the allowance is unchanged. Separately simulate loss of the response after commit. Require a single owner chat, one question and at most one answer request. |
| Remove a second adult after a private Deep Study chat | With separate accounts verify that the purchaser cannot read or download the conversation before or after removal. Confirm the member keeps the saved chat and their new allowance matches the service. |
| Check Memory after Family removal | Use the former adult’s account with permission and Memory enabled. Create two chats with the same distinctive synthetic topic. In the second chat ask about that topic. Only the first title should match as a previous conversation. Archive the first, repeat in English and Spanish and check that neither title is retrieved. Check the purchaser separately. Use a fresh question and inspect retrieval results separately from the open thread’s own messages. |
| Delete a disposable household owner's account | With one joined adult, check for one successor. Confirm the adult still sees shared prayers and their own private chats. The former owner's private chats and paid access must be absent. Verify an unrelated account separately. Repeat without a successor in a separate test household. Leave the Apple grace tester untouched. |
| Compare downloads after archive and deletion | Confirm only the archived chat appears in the owner’s next download. Check the other account’s download for both synthetic markers. Neither should appear. Keep the results only. |
| Reopen an older saved answer with unusable optional details | In an isolated fixture, confirm saved text remains readable and copyable, source availability is not asserted, and the app does not send a new question. Compare with a well-formed answer whose source controls remain available. |
| Open a saved chat while an earlier question is in progress | In an isolated fixture, choose a chat before provider dispatch and verify that the unsent question stops. Repeat after dispatch, including a failed history read. Check the original history and balance before resending; a late result must not appear in the newly selected chat. |
| Archive and delete two different synthetic chats | Check that archiving hides the chat while retaining its messages. A rejected deletion must preserve the conversation. A successful deletion should remove its messages and leave the other account intact. |
| Review customer Membership and the owner panel | Require regular pricing and support links. Confirm there are no Sandbox purchase, test expiration or internal checkout controls. Use a separate diagnostic build for the owner test panel. |
| Browse with 51 disposable records | Verify 50 entries on page one and one on page two. Remove the last item, return to page one and switch accounts during a reload. Confirm no old entries appear. |
| End just one of two sessions | Confirm the closed session cannot change AI consent or Memory, read private history or start a new chat. Keep the other session open and verify the saved settings remain unchanged. |
| Lose a reply after a shared adult’s request is accepted | In a disposable environment, record both adults’ balances. Drop one successful response. Confirm a single saved question, no saved answer, one use on the adult’s account and no change for the purchaser. Refresh from a second session. The counts must agree. Repeat with a new question after seat removal while Personal Plus is active. |
| Check a Family lapse and renewal | Confirm paid tools stop for both adults during a lapse, shared records survive and the purchaser cannot see the other adult’s chat. Renew once with an accepted adult, then again after removal. Only the accepted adult should regain access. |
| Change the allowance during checkout | On a test service, pause checkout or withhold a previously displayed daily limit while Membership is waiting. Confirm that no purchase sheet opens, Restore stays available and a fresh tap is required. Check both languages. |
| Interrupt sign-in removal after erasing the profile | On an isolated build with a disposable login and an injected Auth failure, verify that both sessions lose new Ask and billing access. Reopen the app and verify that review appears before setup asks for a name. Switch languages, inspect the Apple renewal warning and return without confirming. Check that no second deletion request was sent. Confirm manually, then verify the other account can still sign in. |
| Interrupt device cleanup after confirmed deletion | Reopen the app. Use Retry device cleanup. Verify no second request reaches the deletion endpoint. Repeat in Spanish and verify the wording above. |
| Reopen without a status response | Simulate an unavailable read service. Use Account options on the first setup screen. Verify that delayed results cannot open the previous account’s review when switching accounts. |
| Observe two deletion attempts | Use two sessions of one disposable account. Check for a single successful closure, a clear pending or signed-out state in the second session, and no automatic retry. After relaunch, verify device cleanup on both devices. |
| Check the two deletion paths | Cancel memory deletion and verify the records remain. With disposable data, confirm it affects only the selected account’s memories. Use a separate disposable account for full deletion and verify the Apple renewal reminder. |
| Open purchase help before deletion in both languages | Check the warning about retained Apple references, original account ID and same-email recovery. Verify support and Apple subscription management separately. A failed link must leave cancellation and deletion available. |
| Resolve a purchase after account closure | Use a disposable purchase outside the grace test. Verify the signed-out support route, and confirm that matching an email or becoming the household owner cannot transfer access. Document the approved resolution for the original subscriber before sign-off. |

## Public page follow-up

The [signed-out help](../../src/components/SignedOutSubscriptionHelp.tsx) opens Apple's subscription and billing pages as well as SOLAPATH Support. The December 18 desktop walkthrough still found only in-app feedback and a separate public deletion email. Do not direct billing inquiries to the deletion action.

The [bilingual support fragment](release-host/subscription-help-fragment.mjs) is an unpublished draft. It has no default recipient. From the repository root, run `node --test tests/subscriptions/release-host/subscription-help-fragment.test.mjs` and preview with `node tests/subscriptions/release-host/subscription-help-fragment.mjs access@example.invalid`. The preview address cannot receive mail. Three local checks covered both languages, the Apple links, fixed subject, missing contact and invalid address handling. These checks are separate from the app workflow.

Before using the fragment, confirm a monitored support address with the owner. Render with that address and have a second person verify the recipient. Keep the separate deletion process intact. Test from a signed-out phone in each language, including the visible address when a mail app is unavailable. With authorization, verify delivery and response using only a synthetic case. Never request raw receipts or credentials by email. Record the outcome without the message contents. Keep account recovery open until an approved ownership check and resolution process have been demonstrated.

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
