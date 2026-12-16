import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { appleDiagnostic, appleTrialStatus, internalAppleCheckoutAvailable, type AppleTestMode, loadAppleProducts, manageAppleSubscriptions, restoreAppleSamples, testApplePurchase, verifyAppleTestEnvironment, type AppleProduct, type VerifiedAppleSample } from '@/lib/appleSubscriptions';

export default function AppleSubscriptionTesting() {
  const { language } = useLanguage();
  const t = (en: string, es: string) => language === 'es' ? es : en;
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [sandboxVerified, setSandboxVerified] = useState(false);
  const [verificationPlanId, setVerificationPlanId] = useState<string | null>(null);
  const [internalAvailable, setInternalAvailable] = useState(false);
  const [internalAttempted, setInternalAttempted] = useState(false);
  const [internalConfirmed, setInternalConfirmed] = useState(false);
  const [products, setProducts] = useState<AppleProduct[]>([]);
  const [samples, setSamples] = useState<VerifiedAppleSample[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ product: AppleProduct; mode: AppleTestMode } | null>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    confirmationRef.current?.focus({ preventScroll: true });
    confirmationRef.current?.scrollIntoView({ block: 'start' });
  }, [selected]);
  const title = (p: AppleProduct) => p.id.includes('.family.') ? t('Family', 'Familia') : 'Personal Plus';
  const interval = (p: AppleProduct) => p.id.endsWith('.annual') ? t('per year, billed annually', 'al año, con pago anual') : t('per month', 'al mes');
  const hasWeekTrial = (p: AppleProduct) => appleTrialStatus(p).trialAvailable;
  const offerText = (p: AppleProduct) => {
    const status = appleTrialStatus(p);
    switch (status.offer) {
      case 'seven_day': return t('Seven-day free trial returned by Apple.', 'Apple devolvió una prueba gratuita de siete días.');
      case 'missing': return t('Apple returned no introductory offer for this product.', 'Apple no devolvió una oferta introductoria para este producto.');
      case 'not_free': return t('Apple returned an introductory offer that is not a free trial.', 'Apple devolvió una oferta introductoria que no es una prueba gratuita.');
      case 'different_duration': return t('Apple returned a free trial with a different duration.', 'Apple devolvió una prueba gratuita con otra duración.');
      default: return t('Introductory offer metadata is unavailable.', 'Los datos de la oferta introductoria no están disponibles.');
    }
  };
  const durationText = (p: AppleProduct) => {
    const units: Record<string, string> = {
      day: t('day(s)', 'día(s)'), week: t('week(s)', 'semana(s)'),
      month: t('month(s)', 'mes(es)'), year: t('year(s)', 'año(s)'),
    };
    const unit = typeof p.trialUnit === 'string' && Object.prototype.hasOwnProperty.call(units, p.trialUnit) ? units[p.trialUnit] : t('unknown unit', 'unidad desconocida');
    const value = typeof p.trialValue === 'number' && Number.isSafeInteger(p.trialValue) && p.trialValue > 0 ? String(p.trialValue) : t('unknown', 'desconocido');
    const count = typeof p.trialPeriodCount === 'number' && Number.isSafeInteger(p.trialPeriodCount) && p.trialPeriodCount > 0 ? String(p.trialPeriodCount) : t('unknown', 'desconocido');
    return t('StoreKit duration:', 'Duración de StoreKit:') + ' ' + value + ' ' + unit + ' · ' + t('Period count:', 'Número de períodos:') + ' ' + count;
  };
  const eligibilityText = (p: AppleProduct) => {
    const status = appleTrialStatus(p).eligibility;
    return status === 'eligible' ? t('Apple reports this account is eligible.', 'Apple indica que esta cuenta es elegible.') : status === 'ineligible' ? t('Apple reports this account is not eligible.', 'Apple indica que esta cuenta no es elegible.') : t('Account eligibility is unknown.', 'Se desconoce la elegibilidad de la cuenta.');
  };
  const run = async (action: () => Promise<void>, options: { loadingPlans?: boolean; verificationPlanId?: string } = {}) => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); setMessage('');
    setVerificationPlanId(options.verificationPlanId ?? null);
    try { await action(); }
    catch (err) {
      const failure = err && typeof err === 'object' ? err as { message?: unknown; code?: unknown } : {};
      const code = typeof failure.message === 'string' ? failure.message : '';
      const diagnostic = appleDiagnostic(err);
      setSelected(null); setSandboxVerified(false);
      setError(code.includes('sandbox_required') ? t('Apple has not verified this installation as SOLAPATH sandbox. Test checkout remains locked. Use the TestFlight build.', 'Apple no ha verificado esta instalación como sandbox de SOLAPATH. La compra de prueba sigue bloqueada. Usa la versión de TestFlight.')
        : code.includes('purchase_scene_unavailable') ? t('The active iPhone window is unavailable for checkout. Return to the foreground and refresh purchases before another attempt.', 'La ventana activa del iPhone no está disponible para la compra. Regresa a la aplicación y actualiza las compras antes de otro intento.')
        : code.includes('scene_checkout_ios_17_required') ? t('This internal checkout diagnostic requires iOS 17 or later.', 'Este diagnóstico interno requiere iOS 17 o posterior.')
        : code.includes('ios_16_required') || code.includes('ios_required') ? t('Use an iPhone with iOS 16 or later.', 'Usa un iPhone con iOS 16 o posterior.')
        : code.includes('app_owner_required') ? t('Only the signed-in app owner can run this test.', 'Solo el propietario de la aplicación puede realizar esta prueba.')
        : code.includes('trial_unavailable') ? t('Apple no longer confirms a seven-day trial. Reload the plans or use a fresh sandbox test account.', 'Apple ya no confirma una prueba de siete días. Recarga los planes o usa una nueva cuenta de prueba sandbox.')
        : options.loadingPlans ? `${t('Unable to load Apple plans. No purchase was started. Diagnostic:', 'No se pudieron cargar los planes de Apple. No se inició ninguna compra. Diagnóstico:')} ${diagnostic}`
        : code.includes('verification_failed_persistence') ? t('The server did not confirm a durable transaction record. Do not purchase again. Use Refresh purchases to retry safely.', 'El servidor no confirmó un registro duradero de la transacción. No vuelvas a comprar. Usa Actualizar compras para reintentar de forma segura.')
        : code.includes('verification_failed') || code.includes('unverified_transaction') || code.includes('account_mismatch') ? t('A purchase could not be verified. Do not purchase again. Use Refresh purchases to retry verification.', 'No se pudo verificar una compra. No vuelvas a comprar. Usa Actualizar compras para intentar verificarla de nuevo.')
        : `${t('Apple could not complete this action. Diagnostic:', 'Apple no pudo completar esta acción. Diagnóstico:')} ${diagnostic}`);
    } finally { locked.current = false; setBusy(false); }
  };
  const verifySandbox = (planId?: string) => run(async () => {
    setSelected(null);
    setSandboxVerified(false);
    await verifyAppleTestEnvironment();
    setSandboxVerified(true);
  }, { verificationPlanId: planId });
  return <section className="premium-card p-5 space-y-4">
    <h2 className="font-serif text-xl text-ivory-100">{t('Apple subscription testing', 'Pruebas de suscripción de Apple')}</h2>
    <p className="text-sm text-ivory-300">{t('App owner only · Apple Sandbox · No real charges. This checks checkout and signed transactions; it does not change anyone’s access. Your free access remains in place.', 'Solo el propietario · Sandbox de Apple · Sin cargos reales. Verifica compras y transacciones firmadas; no cambia el acceso de nadie. Tu acceso gratuito se mantiene.')}</p>
    <p className="text-sm text-ivory-300">{t('Apple controls trial eligibility and sandbox renewal timing. A pending purchase requires approval. Return here and refresh after approval, cancellation, or renewal.', 'Apple controla la elegibilidad de la prueba y los tiempos de renovación del sandbox. Una compra pendiente requiere aprobación. Regresa y actualiza después de aprobar, cancelar o renovar.')}</p>
    <p className="text-sm text-ivory-300">{t('Load Apple plans reads prices without starting a purchase. Verify Apple test environment separately before any test checkout; Apple may ask you to sign in.', 'Cargar planes de Apple consulta los precios sin iniciar una compra. Verifica el entorno de prueba de Apple por separado antes de cualquier compra de prueba; Apple puede pedirte que inicies sesión.')}</p>
    <p role="status" className="text-sm text-ivory-300">{sandboxVerified ? t('Apple sandbox verified. Standard checkout tests and eligible trial tests are available.', 'Sandbox de Apple verificado. Las compras de prueba estándar y las pruebas elegibles están disponibles.') : t('Test checkout is locked until Apple sandbox verification succeeds.', 'La compra de prueba está bloqueada hasta que se verifique el sandbox de Apple.')}</p>
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
        setSelected(null); setProducts([]); setInternalAvailable(false);
        const rows = await loadAppleProducts(); setProducts(rows);
        setInternalAvailable(await internalAppleCheckoutAvailable());
        if (!rows.length) setMessage(t('No products returned by Apple. Check product availability and Paid Apps agreement status in App Store Connect.', 'Apple no devolvió productos. Revisa su disponibilidad y el acuerdo de apps de pago en App Store Connect.'));
      }, { loadingPlans: true })}>{t('Load Apple plans', 'Cargar planes de Apple')}</button>
      <button className="btn-secondary" disabled={busy} onClick={() => void verifySandbox()}>{t('Verify Apple test environment', 'Verificar entorno de prueba de Apple')}</button>
      <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
        setSamples([]); const rows = await restoreAppleSamples(false); setSamples(rows);
        setMessage(rows.length ? t('Purchase samples verified.', 'Muestras de compra verificadas.') : t('No verified current or unfinished sandbox purchases found.', 'No se encontraron compras sandbox verificadas actuales ni pendientes.'));
      })}>{t('Refresh purchases', 'Actualizar compras')}</button>
      <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
        setSamples([]); const rows = await restoreAppleSamples(true); setSamples(rows);
        setMessage(rows.length ? t('Restored purchase samples verified.', 'Muestras restauradas verificadas.') : t('No verified sandbox purchases found for this Apple account.', 'No se encontraron compras sandbox verificadas para esta cuenta de Apple.'));
      })}>{t('Restore Purchases', 'Restaurar compras')}</button>
      <button className="btn-secondary" disabled={busy || !sandboxVerified} onClick={() => void run(manageAppleSubscriptions)}>{t('Manage subscription', 'Administrar suscripción')}</button>
    </div>
    {internalAvailable && <p className="text-sm text-ivory-300">{t('Internal TestFlight diagnostic enabled. This does not verify AppTransaction or grant premium access. Use only the Apple internal TestFlight build.', 'Diagnóstico interno de TestFlight habilitado. No verifica AppTransaction ni concede acceso premium. Usa solo la versión interna de TestFlight de Apple.')}</p>}
    {busy && !verificationPlanId && <p role="status">{t('Working with Apple…', 'Conectando con Apple…')}</p>}
    {error && !verificationPlanId && <p role="alert" className="text-error">{error}</p>}
    {message && <p role="status" className="text-ivory-200">{message}</p>}
    {products.map(p => <div key={p.id} className="rounded-xl border border-ink-600 p-4 space-y-2">
      <h3 className="text-ivory-100">{title(p)} — {p.price} {interval(p)}</h3>
      <p className="text-sm text-ivory-300">{hasWeekTrial(p) ? t('7 days free, then automatic renewal at the price above unless canceled.', '7 días gratis; después se renueva automáticamente al precio indicado salvo cancelación.') : t('Apple has not confirmed a seven-day trial for this account and product. Trial checkout is unavailable.', 'Apple no ha confirmado una prueba de siete días para esta cuenta y producto. La compra de prueba no está disponible.')}</p>
      <p className="text-xs text-ivory-300">{t('Offer:', 'Oferta:')} {offerText(p)}</p>
      {p.introOfferIsFreeTrial === true && <p className="text-xs text-ivory-300">{durationText(p)}</p>}
      <p className="text-xs text-ivory-300">{t('Eligibility:', 'Elegibilidad:')} {eligibilityText(p)}</p>
      {verificationPlanId === p.id && <>
        {busy && <p role="status">{t('Verifying Apple sandbox…', 'Verificando el entorno de pruebas de Apple…')}</p>}
        {error && <p role="alert" className="text-error">{error}</p>}
        {sandboxVerified && <p role="status">{t('Apple sandbox verified.', 'Sandbox de Apple verificado.')}</p>}
      </>}
      {!sandboxVerified && <div className="space-y-2">
        <p className="text-sm text-ivory-300">{t('Verify Apple sandbox to enable purchase review.', 'Verifica el sandbox de Apple para habilitar la revisión de compra.')}</p>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void verifySandbox(p.id)}>{t('Verify Apple test environment', 'Verificar entorno de prueba de Apple')}</button>
      </div>}
      <button className="btn-secondary disabled:opacity-50 disabled:cursor-not-allowed" disabled={busy || !sandboxVerified || !hasWeekTrial(p)} onClick={() => setSelected({ product: p, mode: 'trial' })}>{t('Review trial test', 'Revisar prueba')}</button>
      <button className="btn-secondary disabled:opacity-50 disabled:cursor-not-allowed" disabled={busy || !sandboxVerified} onClick={() => setSelected({ product: p, mode: 'standard' })}>{t('Review standard sandbox purchase', 'Revisar compra estándar sandbox')}</button>
      {internalAvailable && p.id === 'com.rfgforge.solapath.plus.monthly' && <button className="btn-secondary" disabled={busy || internalAttempted} onClick={() => { setInternalConfirmed(false); setSelected({ product: p, mode: 'internal_diagnostic' }); }}>{t('Review internal TestFlight checkout diagnostic', 'Revisar diagnóstico de compra interna de TestFlight')}</button>}
      {selected && selected.product.id === p.id && <div ref={confirmationRef} tabIndex={-1} className="rounded-xl border border-gold-500 p-4 space-y-3" role="group" aria-label={t('Confirm sandbox purchase', 'Confirmar compra sandbox')}>
        <p className="text-ivory-100">{title(selected.product)} — {selected.mode === 'trial' ? t('7 days free, then', '7 días gratis, después') : t('Standard listed price:', 'Precio estándar indicado:')} {selected.product.price} {interval(selected.product)}.</p>
        {selected.mode === 'standard' && <p className="text-sm text-ivory-300">{t('Trial eligibility is not required for this test. Apple may still apply an eligible offer; review the actual terms in the Apple sheet. No real charge in sandbox.', 'No se requiere elegibilidad para esta prueba. Apple puede aplicar una oferta elegible; revisa los términos reales en la pantalla de Apple. No hay cargos reales en sandbox.')}</p>}
        <p className="text-sm text-ivory-300">{t('Sandbox test only. Confirm the offer in Apple’s purchase sheet. Cancel through Manage subscription to stop renewal. Sandbox time may run faster than seven calendar days.', 'Solo prueba sandbox. Confirma la oferta en la pantalla de compra de Apple. Cancela en Administrar suscripción para detener la renovación. El tiempo del sandbox puede ser más rápido que siete días naturales.')}</p>
        {selected.mode === 'internal_diagnostic' && <label className="flex gap-2 text-sm text-ivory-300"><input type="checkbox" checked={internalConfirmed} onChange={e => setInternalConfirmed(e.target.checked)} />{t('I verified this build is marked Internal in App Store Connect. I will cancel if Apple does not identify the purchase as a sandbox test. The trial or price shown by Apple is authoritative.', 'Confirmé que esta versión está marcada como interna en App Store Connect. Cancelaré si Apple no identifica la compra como una prueba sandbox. Los términos que muestre Apple son los definitivos.')}</label>}
        <button className="btn-primary" disabled={busy || (selected.mode === 'internal_diagnostic' ? !internalAvailable || internalAttempted || !internalConfirmed : !sandboxVerified)} onClick={() => void run(async () => {
          if (selected.mode === 'internal_diagnostic') { if (!internalAvailable || internalAttempted || !internalConfirmed) return; setInternalAttempted(true); }
          const result = await testApplePurchase(selected.product.id, selected.mode); setSelected(null); setSamples(result.samples);
          setMessage(result.status === 'cancelled' ? t('StoreKit returned cancellation. No purchase was confirmed. If no Apple sheet appeared, report this result before retrying.', 'StoreKit devolvió una cancelación. No se confirmó ninguna compra. Si no apareció la pantalla de Apple, informa este resultado antes de reintentar.') : result.status === 'pending' ? t('Awaiting Apple approval. Refresh after approval.', 'Pendiente de aprobación de Apple. Actualiza después de aprobar.') : t('Apple transaction verified by the server. Access is unchanged.', 'Transacción de Apple verificada por el servidor. El acceso no ha cambiado.'));
          setProducts([]); // Reload eligibility before any second trial attempt.
        })}>{t('Continue to Apple test checkout', 'Continuar a la compra de prueba de Apple')}</button>
        <button className="btn-secondary ml-2" disabled={busy} onClick={() => setSelected(null)}>{t('Cancel', 'Cancelar')}</button>
      </div>}
    </div>)}
    {samples.map(s => <div key={s.transactionId} className="rounded-xl border border-ink-600 p-3 text-sm text-ivory-200">
      <p>{s.productId}</p>
      <p>{t('Verified sandbox sample', 'Muestra sandbox verificada')}: {s.state === 'active_sample' ? t('Active at signed snapshot', 'Activa en la muestra firmada') : s.state === 'expired' ? t('Expired', 'Vencida') : s.state === 'revoked' ? t('Revoked', 'Revocada') : t('Replaced by an upgrade', 'Reemplazada por una mejora')}</p>
      <p>{t('Transaction record', 'Registro de transacción')}: {s.persistence.outcome === 'stored' ? t('Saved', 'Guardado') : t('Already saved', 'Ya guardado')}</p>
      <p>{t('Reference ending in', 'Referencia terminada en')} {s.transactionId.slice(-6)}</p>
      <p>{t('Sample expiration', 'Vencimiento de la muestra')}: {new Date(s.expiresAt).toLocaleString(language === 'es' ? 'es-US' : 'en-US')}</p>
    </div>)}
  </section>;
}
