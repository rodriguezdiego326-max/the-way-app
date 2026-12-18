import { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { appleDiagnostic, loadMembershipProducts, appleTrialStatus, type AppleProduct } from '@/lib/appleSubscriptions';
import { loadCustomerBillingStatus, purchaseCustomerMembership, restoreCustomerMembership, type CustomerBillingStatus } from '@/lib/customerAppleSubscriptions';
import { openPrivacyPolicy } from '@/lib/privacyConfig';
import { loadStagingSandboxPlan, stagingMembershipRecheckDelay, startStagingFamilyExpiryTest, type StagingSandboxPlan } from '../lib/stagingSandboxPlan';

import { loadStagingFamilyProduct, manageStagingFamilySubscription, purchaseStagingFamily, refreshStagingFamilyPurchase, requestStagingFamilyRefund, stagingFamilyCheckoutEnabled } from '../lib/stagingFamilySandboxCheckout';

type Access = { owner: boolean; subscription: boolean; translation: boolean };
export default function MembershipScreen({ onBack }: { onBack: () => void }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const [annual, setAnnual] = useState(false);
  const [products, setProducts] = useState<AppleProduct[]>([]);
  const [stagingPrice, setStagingPrice] = useState<string | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [accessError, setAccessError] = useState(false);
  const [priceError, setPriceError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [linkError, setLinkError] = useState(false);
  const [billing, setBilling] = useState<CustomerBillingStatus>({ enabled: false });
  const [stagingPlan, setStagingPlan] = useState<StagingSandboxPlan | null>(null);
  const [checkingStagingSubscription, setCheckingStagingSubscription] = useState(false);
  const [stagingRefundCheckUntil, setStagingRefundCheckUntil] = useState(0);
  const [startingExpiry, setStartingExpiry] = useState(false);
  const [expiryStartError, setExpiryStartError] = useState(false);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseNotice, setPurchaseNotice] = useState('');
  // A receipt can describe the existing tier while a change is pending.
  // Keep this review local to the open screen. It never grants access.
  const [review, setReview] = useState<{
    target: 'personal_plus' | 'family'; changingTier: boolean;
    outcome: 'pending' | 'unconfirmed' | 'verified';
  } | null>(null);
  const [receiptProblem, setReceiptProblem] = useState(false);
  const unavailable = !billing.enabled && billing.unavailable === true && !stagingFamilyCheckoutEnabled;
  const checkoutPaused = billing.enabled && !billing.checkoutEnabled;
  const needsReview = Boolean(review) || receiptProblem;
  const canPurchase = billing.enabled && billing.checkoutEnabled === true && !needsReview && !stagingFamilyCheckoutEnabled;
  const checkoutLabel = () => {
    if (unavailable) return text('Plan unavailable', 'Plan no disponible');
    if (checkoutPaused) return text('New purchases paused', 'Compras nuevas en pausa');
    if (billing.enabled && needsReview) return text('Review purchase below', 'Revisa la compra abajo');
    if (!canPurchase) return text('Subscriptions coming soon', 'Suscripciones próximamente');
    return purchaseBusy ? text('Processing…', 'Procesando…') : text('Continue with Apple', 'Continuar con Apple');
  };
  const checkoutHint = unavailable
    ? text('Refresh plan details to try again.', 'Actualiza los detalles del plan para volver a intentarlo.')
    : billing.enabled && needsReview
      ? text('Check receipts or manage your subscription below.', 'Verifica los recibos o administra tu suscripción abajo.')
      : checkoutPaused ? text('You can still restore a previous purchase.', 'Aún puedes restaurar una compra anterior.') : null;
  const reviewMessage = review?.outcome === 'pending'
    ? text('Apple is still processing your purchase. Do not buy again.', 'Apple todavía está procesando tu compra. No vuelvas a comprar.')
    : review?.outcome === 'verified'
      ? text('Receipt verified. Check Apple subscriptions for a scheduled plan change. Do not buy again.', 'Recibo verificado. Consulta las suscripciones de Apple para ver si hay un cambio de plan programado. No vuelvas a comprar.')
      : review ? text('We could not confirm your purchase. Check receipts before restoring. Do not buy again.', 'No pudimos confirmar tu compra. Verifica los recibos antes de restaurar. No vuelvas a comprar.') : '';
  useEffect(() => {
    if (!review || !billing.enabled || billing.plan !== review.target) return;
    // Seeing the same plan again cannot confirm a pending interval change.
    if (!review.changingTier && review.outcome !== 'verified') return;
    setReview(null);
    if (!receiptProblem) setPurchaseNotice(review.changingTier
      ? (es ? 'Tu plan ha cambiado.' : 'Your plan has changed.')
      : (es ? 'Recibo verificado. Consulta tus fechas de cobro en las suscripciones de Apple.' : 'Receipt verified. Check Apple subscriptions for your billing dates.'));
  }, [billing, review, receiptProblem, es]);
  const ios = Capacitor.getPlatform() === 'ios';
  const stagingRenewalPending = checkingStagingSubscription || Boolean(stagingPlan?.renewalCheckUntil);
  const stagingRefundPending = Boolean(stagingPlan?.familyAccess) && Date.now() < stagingRefundCheckUntil;
  useEffect(() => {
    let active = true;
    setLoading(true); setAccess(null); setProducts([]); setAccessError(false); setPriceError(false); setStagingPlan(null); setStagingPrice(null); setCheckingStagingSubscription(false);
    const status = loadStagingSandboxPlan().then(async plan => {
      if (plan) {
        if (active) setStagingPlan(plan);
        return;
      }
      const { data, error } = await supabase.rpc('get_my_membership_preview_status').abortSignal(AbortSignal.timeout(15000));
      if (!active) return;
      if (error || !data || ['owner', 'subscription', 'translation'].some(key => typeof data[key] !== 'boolean')) setAccessError(true);
      else setAccess(data as Access);
    }).catch(() => { if (active) setAccessError(true); });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { if (ios) timer = setTimeout(() => reject(new Error('catalog_timeout')), 15000); });
    const loadPrices = async () => {
      if (stagingFamilyCheckoutEnabled) {
        const product = await loadStagingFamilyProduct();
        if (active) setStagingPrice(product?.price ?? null);
        return [];
      }
      return loadMembershipProducts();
    };
    const catalog = ios ? Promise.race([loadPrices(), timeout]).then(rows => { if (active) setProducts(rows); }).catch(() => { if (active) setPriceError(true); }) : Promise.resolve();
    setBilling({ enabled: false });
    const billingStatus = loadCustomerBillingStatus().then(value => { if (active) setBilling(value); });
    Promise.allSettled([status, catalog, billingStatus]).then(() => { clearTimeout(timer); if (active) setLoading(false); });
    return () => { active = false; clearTimeout(timer); };
  }, [attempt, ios]);
  useEffect(() => {
    if (!stagingPlan) return;
    const renewalDelay = stagingMembershipRecheckDelay(stagingPlan);
    const refundPending = stagingPlan.familyAccess && Date.now() < stagingRefundCheckUntil;
    const delay = refundPending ? Math.min(2000, renewalDelay ?? 2000) : renewalDelay;
    if (delay === null) return;
    let current = true;
    const timer = setTimeout(async () => {
      if (stagingPlan.verifiedApplePurchase && delay === renewalDelay) setCheckingStagingSubscription(true);
      const updated = await loadStagingSandboxPlan(4500).catch(() => null);
      if (!current) return;
      setStagingPlan(updated);
      setAccessError(!updated);
      setCheckingStagingSubscription(false);
    }, delay);
    return () => { current = false; clearTimeout(timer); };
  }, [stagingPlan, stagingRefundCheckUntil]);
  const beginExpiryTest = async () => {
    setStartingExpiry(true); setExpiryStartError(false);
    try {
      if (await startStagingFamilyExpiryTest()) setAttempt(n => n + 1);
      else setExpiryStartError(true);
    } catch { setExpiryStartError(true); }
    finally { setStartingExpiry(false); }
  };
  const open = async (url: string) => {
    setLinkError(false);
    try { await Browser.open({ url }); } catch { setLinkError(true); }
  };
  const checkout = async (productId: string) => {
    if (!billing.enabled || !canPurchase || purchaseBusy || loading) return;
    const target: 'family' | 'personal_plus' = productId.includes('.family.') ? 'family' : 'personal_plus';
    const changingTier = billing.plan !== target;
    setPurchaseBusy(true); setPurchaseNotice('');
    try {
      const result = await purchaseCustomerMembership(productId);
      if (result === 'cancelled') setPurchaseNotice(text('Purchase cancelled.', 'Compra cancelada.'));
      else setReview({ target, changingTier, outcome: result });
    } catch (error) {
      if (error instanceof Error && error.message === 'checkout_paused') {
        setPurchaseNotice(text('New purchases are paused. You can still restore purchases.', 'Las compras nuevas están en pausa. Aún puedes restaurar tus compras.'));
      } else if (error instanceof Error && ['billing_disabled','plan_unavailable','sign_in_required','account_changed'].includes(error.message)) {
        setPurchaseNotice(text('Refresh plan details for the current account.', 'Actualiza los detalles del plan de la cuenta actual.'));
      } else {
        setReview({ target, changingTier, outcome: 'unconfirmed' });
      }
    } finally { setPurchaseBusy(false); setAttempt(n => n + 1); }
  };
  const recoverPurchases = async (syncWithApple: boolean) => {
    if (!billing.enabled || stagingFamilyCheckoutEnabled || purchaseBusy || loading) return;
    setPurchaseBusy(true); setPurchaseNotice('');
    try {
      const result = await restoreCustomerMembership(syncWithApple);
      setReceiptProblem(result.unresolved > 0);
      if (result.unresolved) {
        setPurchaseNotice(text('Some purchases could not be verified. Do not buy again.', 'No se pudieron verificar algunas compras. No vuelvas a comprar.'));
      } else if (result.verified) {
        setPurchaseNotice(review
          ? text('Receipts checked. Your current plan is shown above.', 'Recibos revisados. Tu plan actual aparece arriba.')
          : text('Receipts verified. Check your current plan above.', 'Recibos verificados. Consulta tu plan actual arriba.'));
      } else {
        setPurchaseNotice(syncWithApple
          ? text('No eligible purchases found.', 'No se encontraron compras elegibles.')
          : text('No receipts found on this device for this account. Restore purchases can sync with Apple.',
              'No se encontraron recibos en este dispositivo para esta cuenta. Restaurar compras permite sincronizar con Apple.'));
      }
    } catch {
      setReceiptProblem(true);
      setPurchaseNotice(syncWithApple
        ? text('Restore failed. Use Check receipts to look for purchases on this device. Do not buy again.',
            'No se pudieron restaurar las compras. Usa Verificar recibos para buscar compras en este dispositivo. No vuelvas a comprar.')
        : text('Could not check receipts. Do not buy again.', 'No se pudieron verificar los recibos. No vuelvas a comprar.'));
    } finally { setPurchaseBusy(false); setAttempt(n => n + 1); }
  };
  const stagingCheckout = async (action: 'purchase' | 'refresh' | 'restore' | 'manage' | 'refund') => {
    setPurchaseBusy(true);
    setPurchaseNotice('');
    try {
      if (action === 'manage') {
        await manageStagingFamilySubscription();
      } else if (action === 'refund') {
        const status = await requestStagingFamilyRefund();
        if (status === 'submitted') {
          setStagingRefundCheckUntil(Date.now() + 45000);
          setPurchaseNotice(text('Sandbox refund request sent to Apple.', 'La solicitud de reembolso de prueba se envió a Apple.'));
        } else {
          setPurchaseNotice(text('Sandbox refund request cancelled.', 'Solicitud de reembolso de prueba cancelada.'));
        }
      } else if (action === 'refresh' || action === 'restore') {
        const verified = await refreshStagingFamilyPurchase(action === 'restore');
        if (verified) {
          setPurchaseNotice(action === 'restore'
            ? text('Sandbox restore completed.', 'Restauración de prueba completada.')
            : text('Sandbox receipt verified.', 'Recibo de prueba verificado.'));
        } else {
          setPurchaseNotice(text('No eligible Sandbox transactions were found.', 'No se encontraron transacciones de prueba elegibles.'));
        }
      } else {
        const status = await purchaseStagingFamily();
        if (status === 'restore_required') {
          setPurchaseNotice(text(
            'Use Restore Sandbox purchases to sync this purchase with Apple.',
            'Usa Restaurar compras de prueba para sincronizar esta compra con Apple.',
          ));
        } else {
          setPurchaseNotice(status === 'verified' ? text('Sandbox receipt verified.', 'Recibo de prueba verificado.')
            : status === 'pending' ? text('Apple is still processing the Sandbox purchase.', 'Apple todavía está procesando la compra de prueba.')
            : text('Sandbox purchase cancelled.', 'Compra de prueba cancelada.'));
        }
      }
    } catch (error) {
      const diagnostic = appleDiagnostic(error);
      if (action === 'manage') {
        setPurchaseNotice(text('Apple could not open subscription settings.', 'Apple no pudo abrir los ajustes de suscripción.'));
      } else if (diagnostic !== 'apple_diagnostic_unavailable') {
        setPurchaseNotice(text(
          `StoreKit could not complete the Sandbox request. Code ${diagnostic}`,
          `StoreKit no pudo completar la solicitud de prueba. Código ${diagnostic}`,
        ));
      } else if (action === 'refund') {
        setPurchaseNotice(text('Apple could not confirm the refund request.', 'Apple no pudo confirmar la solicitud de reembolso.'));
      } else if (action === 'restore') {
        setPurchaseNotice(text('Could not restore Sandbox purchases.', 'No se pudieron restaurar las compras de prueba.'));
      } else {
        setPurchaseNotice(text(
          'Could not verify the Sandbox purchase. Use Restore Sandbox purchases to sync with Apple.',
          'No se pudo verificar la compra de prueba. Usa Restaurar compras de prueba para sincronizar con Apple.',
        ));
      }
    } finally {
      setPurchaseBusy(false);
      setAttempt(n => n + 1);
    }
  };
  return <div className="app-container bg-ink-950 bg-parchment min-h-screen nav-safe-padding">
    <header className="px-6 pt-14 safe-top flex items-center justify-between">
      <button type="button" onClick={onBack} className="btn-ghost" aria-label={text('Back to profile', 'Volver al perfil')}><X size={20} /></button>
      <p className="ui-label">{text('Membership', 'Membresía')}</p><span className="w-10" />
    </header>
    <main className="px-6 py-6 space-y-5">
      <h1 className="font-serif text-3xl text-ivory-50">{text('Grow in faith, together.', 'Crezcan juntos en la fe.')}</h1>
      <section className="premium-card p-5 space-y-3" aria-live="polite">
        <h2 className="font-medium text-ivory-100">{text('Your access', 'Tu acceso')}</h2>
        {!stagingPlan && <p className="text-sm text-ivory-300">{accessError ? text('We could not confirm your access. Please retry.', 'No pudimos confirmar tu acceso. Inténtalo de nuevo.') : !access ? text('Checking your access…', 'Consultando tu acceso…') : access.owner ? text('App owner · Full complimentary access', 'Propietario de la aplicación · Acceso completo gratuito') : access.subscription ? text('Complimentary personal subscription access', 'Acceso gratuito a la suscripción personal') : text('No personal subscription grant on file.', 'No hay una concesión de suscripción personal registrada.')}</p>}
        {access && !access.owner && access.translation && <p className="text-sm text-ivory-300">{text('Complimentary translation access', 'Acceso gratuito a la traducción')}</p>}
        {stagingPlan ? <p className="text-sm text-ivory-300" data-testid="staging-membership-plan">
          {stagingRenewalPending
            ? text('Checking Sandbox subscription…', 'Comprobando la suscripción de prueba…')
            : <>{text('Sandbox plan:', 'Plan de prueba:')} {stagingPlan.familyAccess ? text('Family Monthly', 'Familiar mensual') : text('Free', 'Gratis')}</>}
        </p> : billing.enabled ? <p className="text-sm text-ivory-300">{text('Verified paid plan:', 'Plan de pago verificado:')} {billing.plan === 'family' ? text('Family', 'Familia') : billing.plan === 'personal_plus' ? 'Personal Plus' : text('Free', 'Gratis')}</p> : unavailable ? <p role="status" className="text-sm text-ivory-300">{text('We couldn’t check your plan. Refresh plan details to try again.', 'No pudimos consultar tu plan. Actualiza los detalles del plan para volver a intentarlo.')}</p> : <p className="text-sm text-ivory-300">{text('Paid memberships are not available yet. Your current access continues, and viewing these plans does not start a trial or charge.', 'Las membresías de pago aún no están disponibles. Tu acceso actual continúa y ver estos planes no inicia una prueba ni un cobro.')}</p>}
        {stagingPlan && ios && stagingFamilyCheckoutEnabled && <div className="space-y-3">
          <p className="text-sm text-ivory-300">{stagingPrice
            ? text(`Family Monthly (Sandbox) · ${stagingPrice}`, `Familiar mensual (prueba) · ${stagingPrice}`)
            : loading ? text('Loading Sandbox price…', 'Cargando precio de prueba…')
            : text('Sandbox price unavailable.', 'Precio de prueba no disponible.')}</p>
          {!stagingPlan.familyAccess && !stagingRenewalPending && <button type="button" className="btn-secondary"
            disabled={!stagingPrice || purchaseBusy || loading} onClick={() => void stagingCheckout('purchase')}>
            {text('Buy Family Monthly in Sandbox', 'Comprar Familiar mensual en pruebas')}
          </button>}
          <button type="button" className="btn-secondary" disabled={purchaseBusy || loading || stagingRenewalPending}
            onClick={() => void stagingCheckout('refresh')}>
            {text('Refresh Sandbox purchase', 'Actualizar compra de prueba')}
          </button>
          <button type="button" className="btn-secondary" disabled={purchaseBusy || loading || stagingRenewalPending}
            onClick={() => void stagingCheckout('restore')}>
            {text('Restore Sandbox purchases', 'Restaurar compras de prueba')}
          </button>
          {stagingPlan.verifiedApplePurchase && <button type="button" className="btn-secondary"
            disabled={purchaseBusy || loading || stagingRenewalPending} onClick={() => void stagingCheckout('manage')}>
            {text('Manage Sandbox subscription', 'Gestionar suscripción de prueba')}
          </button>}
          {stagingPlan.familyAccess && stagingPlan.verifiedApplePurchase && <button type="button" className="btn-secondary"
            disabled={purchaseBusy || loading || stagingRenewalPending || stagingRefundPending}
            onClick={() => void stagingCheckout('refund')}>
            {text('Request Sandbox refund', 'Solicitar reembolso de prueba')}
          </button>}
          {purchaseNotice && <p role="status" className="text-sm text-ivory-300">{purchaseNotice}</p>}
        </div>}
        {stagingPlan?.deviceTestAvailable && <button type="button" className="btn-secondary"
          disabled={startingExpiry} onClick={() => void beginExpiryTest()}>
          {startingExpiry ? text('Starting test…', 'Iniciando prueba…') : text('Start 90-second expiry test', 'Iniciar prueba de 90 segundos')}
        </button>}
        {expiryStartError && <p role="status">{text('The expiry test could not start. Refresh plan details to check its status.', 'No se pudo iniciar la prueba. Actualiza los detalles del plan para consultar su estado.')}</p>}
        {(access?.owner || access?.subscription || access?.translation) && <p className="text-sm text-ivory-300">{text('Complimentary access does not automatically become paid and does not cancel an existing Apple subscription.', 'El acceso gratuito no se convierte automáticamente en acceso de pago ni cancela una suscripción existente de Apple.')}</p>}
        <p className="text-xs text-ivory-500">{text('Church grants cover the church’s plan, not members’ personal subscriptions.', 'Las concesiones para iglesias cubren el plan de la iglesia, no las suscripciones personales de sus miembros.')}</p>
      </section>
      <h2 className="font-serif text-2xl text-ivory-100">{billing.enabled || unavailable ? text('Membership plans', 'Planes de membresía') : text('Upcoming plans', 'Próximos planes')}</h2>
      <div className="grid grid-cols-2 gap-2" aria-label={text('Billing interval', 'Período de facturación')}>
        {[false, true].map(value => <button type="button" key={String(value)} aria-pressed={annual === value} onClick={() => setAnnual(value)} className={`p-3 rounded-xl border text-sm ${annual === value ? 'border-gold-400 bg-gold-500/10 text-ivory-100' : 'border-ink-700 text-ivory-300'}`}>{value ? text('Yearly', 'Anual') : text('Monthly', 'Mensual')}</button>)}
      </div>
      <section className="premium-card p-5 space-y-2">
        <h3 className="font-serif text-2xl text-ivory-100">{text('Free', 'Gratis')}</h3>
        <p className="text-sm text-ivory-300">{text('Bible reading, personal prayer, manual sermon notes, and participation in features provided by your church.', 'Lectura de la Biblia, oración personal, notas manuales de sermones y participación en las funciones que ofrece tu iglesia.')}</p>
      </section>
      {(['plus', 'family'] as const).map(plan => {
        const product = products.find(p => p.id === `com.rfgforge.solapath.${plan}.${annual ? 'annual' : 'monthly'}`);
        const trial = product ? appleTrialStatus(product).trialAvailable : false;
        const benefits = plan === 'plus' ? [text('Personalized discipleship and Ask SOLAPATH', 'Discipulado personalizado y Pregunta a SOLAPATH'), text('Advanced study and REACH', 'Estudio avanzado y ALCANCE')] : [text('Personal Plus for two adults', 'Personal Plus para dos adultos'), text('Shared family discipleship and catechism', 'Discipulado familiar compartido y catecismo'), text('Parent-guided child profiles', 'Perfiles infantiles guiados por los padres')];
        return <section key={plan} className="premium-card p-5 space-y-3">
          <h3 className="font-serif text-2xl text-ivory-100">{plan === 'plus' ? 'Personal Plus' : text('Family', 'Familia')}</h3>
          <p className="text-ivory-100 font-medium">{product ? `${product.price} ${annual ? text('per year, billed annually', 'al año, con cobro anual') : text('per month', 'al mes')}` : loading ? text('Loading price…', 'Cargando precio…') : text('Price unavailable', 'Precio no disponible')}</p>
          <ul className="space-y-2 text-sm text-ivory-300">{benefits.map(benefit => <li key={benefit} className="flex gap-2"><Check size={16} className="shrink-0 text-gold-300 mt-0.5" />{benefit}</li>)}</ul>
          <p className="text-sm text-ivory-300">{checkoutHint ?? (trial ? text('Apple currently reports eligibility for a seven-day free trial. Eligibility will be checked again when subscriptions become available.', 'Apple indica actualmente que puedes recibir una prueba gratuita de siete días. Se comprobará de nuevo cuando estén disponibles las suscripciones.') : text('Trial availability will be confirmed by Apple before checkout.', 'Apple confirmará la disponibilidad de la prueba antes de la compra.'))}</p>
          <button type="button" disabled={!canPurchase || !product || loading || purchaseBusy} onClick={() => { if (canPurchase && product) void checkout(product.id); }} className="w-full rounded-xl border border-ink-700 p-3 text-ivory-300 disabled:cursor-not-allowed">{checkoutLabel()}</button>
        </section>;
      })}
      <p className="text-sm text-ivory-300">{text('Apple bills auto-renewable subscriptions at the displayed price and interval unless you cancel. If Apple offers you a free trial, check its duration and renewal price before confirming. Cancel at least 24 hours before the trial ends if you do not want it to renew.', 'Apple cobra las suscripciones de renovación automática al precio y período indicados, salvo que las canceles. Si Apple te ofrece una prueba gratuita, comprueba su duración y precio de renovación antes de confirmar. Cancela al menos 24 horas antes de que termine la prueba si no deseas renovarla.')}</p>
      <p className="text-sm text-ivory-300">{text('Live translation is separate from these paid plans. Church membership permissions remain separate from personal subscriptions.', 'La traducción en vivo es independiente de estos planes de pago. Los permisos de membresía de la iglesia son independientes de las suscripciones personales.')}</p>
      {(!ios || priceError) && <p role="status" className="text-sm text-ivory-300">{ios ? text('Apple prices could not be loaded. You can retry below.', 'No se pudieron cargar los precios de Apple. Puedes volver a intentarlo abajo.') : text('Apple prices are available in the iPhone app.', 'Los precios de Apple están disponibles en la aplicación para iPhone.')}</p>}
      <button type="button" className="btn-secondary" disabled={loading || purchaseBusy} onClick={() => setAttempt(n => n + 1)}>{text('Refresh plan details', 'Actualizar detalles de los planes')}</button>
      <section className="premium-card p-5 space-y-3">
        <h2 className="font-medium text-ivory-100">{text('Purchase management', 'Administración de compras')}</h2>
        {billing.enabled && !stagingFamilyCheckoutEnabled && <>
          <p className="text-sm text-ivory-300">{text('Check receipts on this device first. Restore purchases requests a sync with Apple and may ask you to sign in.', 'Primero verifica los recibos de este dispositivo. Restaurar compras solicita una sincronización con Apple y puede pedirte que inicies sesión.')}</p>
          <button type="button" disabled={purchaseBusy || loading} onClick={() => void recoverPurchases(false)} className="btn-secondary text-ivory-300">{text('Check receipts', 'Verificar recibos')}</button>
        </>}
        <button type="button" disabled={!billing.enabled || stagingFamilyCheckoutEnabled || purchaseBusy || loading} onClick={() => void recoverPurchases(true)} className="btn-secondary text-ivory-300">{billing.enabled || unavailable ? text('Restore purchases', 'Restaurar compras') : text('Restore purchases — coming soon', 'Restaurar compras — próximamente')}</button>
        {!billing.enabled && !unavailable && <p className="text-sm text-ivory-300">{text('Purchase restoration in SOLAPATH will be available when memberships launch. You can review existing Apple subscriptions with Apple.', 'La restauración de compras en SOLAPATH estará disponible cuando se lancen las membresías. Puedes consultar las suscripciones existentes de Apple con Apple.')}</p>}
        {!stagingFamilyCheckoutEnabled && reviewMessage && <p role="status" className="text-sm text-ivory-300">{reviewMessage}</p>}
        {!stagingFamilyCheckoutEnabled && purchaseNotice && <p role="status" className="text-sm text-ivory-300">{purchaseNotice}</p>}
        <button type="button" className="btn-secondary" onClick={() => void open('https://apps.apple.com/account/subscriptions')}>{text('Manage Apple subscriptions', 'Administrar suscripciones de Apple')}</button>
        <p className="text-sm text-ivory-300">{text('Deleting your SOLAPATH account does not cancel an Apple subscription. To avoid future renewal charges, cancel through Apple. You may still delete your account without waiting for the subscription to expire.', 'Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple. Para evitar futuros cobros de renovación, cancélala con Apple. Puedes eliminar tu cuenta sin esperar a que venza la suscripción.')}</p>
        <p className="text-sm text-ivory-300">{text('If you have an active purchase but cannot access it, sign in to the original SOLAPATH account and use the Apple Account used for the purchase. Restore when available; do not buy again to resolve a verification problem.', 'Si tienes una compra activa pero no puedes acceder a ella, inicia sesión en la cuenta original de SOLAPATH y usa la cuenta de Apple con la que compraste. Restaura la compra cuando esté disponible; no vuelvas a comprar para resolver un problema de verificación.')}</p>
        <button type="button" className="btn-secondary" onClick={() => void open('https://support.apple.com/118223')}>{text('Request an Apple refund', 'Solicitar un reembolso a Apple')}</button>
      </section>
      <div className="flex flex-wrap gap-4 text-sm">
        <button type="button" className="underline text-ivory-300" onClick={() => void open('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')}>{text('Apple standard terms', 'Términos estándar de Apple')}</button>
        <button type="button" className="underline text-ivory-300" onClick={() => void openPrivacyPolicy()}>{text('Privacy policy', 'Política de privacidad')}</button>
      </div>
      {linkError && <p role="alert" className="text-sm text-ivory-300">{text('Could not open the link. Please try again.', 'No se pudo abrir el enlace. Inténtalo de nuevo.')}</p>}
    </main>
  </div>;
}
