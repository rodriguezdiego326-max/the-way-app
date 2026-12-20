import { useEffect, useId, useRef, useState } from 'react';
import { X, Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { appleDiagnostic, loadMembershipProducts, recheckMembershipQuote, appleTrialStatus, type AppleProduct } from '@/lib/appleSubscriptions';
import { onCustomerBillingRefresh, dismissCheckoutReview, loadCustomerBillingStatus, purchaseCustomerMembership, restoreCustomerMembership, type CustomerBillingStatus } from '@/lib/customerAppleSubscriptions';
import { openPrivacyPolicy } from '@/lib/privacyConfig';
import { loadStagingSandboxPlan, stagingMembershipRecheckDelay, startStagingFamilyExpiryTest, type StagingSandboxPlan } from '../lib/stagingSandboxPlan';

import { loadStagingFamilyProduct, manageStagingFamilySubscription, purchaseStagingFamily, refreshStagingFamilyPurchase, requestStagingFamilyRefund, stagingFamilyCheckoutEnabled } from '../lib/stagingFamilySandboxCheckout';

const showExpiryTools = import.meta.env.MODE === 'staging-recovery' &&
  import.meta.env.VITE_STAGING_FAMILY_EXPIRY_TEST === 'true';

const periodNames: Record<string, string[]> = {
  day: ['day', 'days', 'día', 'días'], week: ['week', 'weeks', 'semana', 'semanas'],
  month: ['month', 'months', 'mes', 'meses'], year: ['year', 'years', 'año', 'años'],
};

function otherTrialText(product: AppleProduct, annual: boolean, es: boolean) {
  const status = appleTrialStatus(product);
  const { trialValue: value, trialUnit: unit, trialPeriodCount: count } = product;
  if (status.offer !== 'different_duration' || status.eligibility !== 'eligible' ||
      count !== 1 || !value || !unit || !Object.prototype.hasOwnProperty.call(periodNames, unit)) return null;
  const duration = value + ' ' + periodNames[unit][(es ? 2 : 0) + (value === 1 ? 0 : 1)];
  return es
    ? `${duration} gratis. Después, ${product.price} al ${annual ? 'año' : 'mes'} salvo que canceles.`
    : `${duration} free, then ${product.price} per ${annual ? 'year' : 'month'} unless you cancel.`;
}

// Prices are already localized by StoreKit. Keep the number of payments
// separate from the length of each period, including multi-month periods.
function paidIntroText(product: AppleProduct, annual: boolean, es: boolean) {
  const { introPrice, introMode, introValue: n, introUnit, introPeriodCount: count } = product;
  if (!product.eligibleForIntro || !introPrice || !introMode || !n || !introUnit || !count) return null;
  const unit = periodNames[introUnit][(es ? 2 : 0) + (n === 1 ? 0 : 1)];
  const duration = n + ' ' + unit;
  const interval = n === 1 ? unit : duration;
  if (es) {
    const first = count === 1 ? `${introPrice} en total por ${duration}.`
      : `${count} pagos de ${introPrice}, uno cada ${interval}.`;
    return `${first} Después, ${product.price} al ${annual ? 'año' : 'mes'} salvo que canceles.`;
  }
  const first = count === 1 ? `${introPrice} total for ${duration}.`
    : `${count} payments of ${introPrice}, one every ${interval}.`;
  return `${first} Then ${product.price} per ${annual ? 'year' : 'month'} unless you cancel.`;
}

type Access = { owner: boolean; subscription: boolean; translation: boolean };
export default function MembershipScreen({ onBack }: { onBack: () => void }) {
  const offerId = useId();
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
  const [acknowledged, setAcknowledged] = useState(false);
  const review = billing.enabled ? billing.review : undefined;
  const reviewUnavailable = billing.enabled && billing.reviewUnavailable;
  // Evidence from a previous screen or a different attempt cannot clear this one.
  const [checkedReview, setCheckedReview] = useState<string | null>(null);
  const [openedReview, setOpenedReview] = useState<string | null>(null);
  const [confirmReview, setConfirmReview] = useState<string | null>(null);
  const [receiptProblem, setReceiptProblem] = useState(false);
  const unavailable = !billing.enabled && billing.unavailable === true && !stagingFamilyCheckoutEnabled;
  const dailyAsk = billing.enabled && billing.checkoutEnabled && !stagingFamilyCheckoutEnabled ? billing.dailyAsk : undefined;
  const balance = billing.enabled && !stagingFamilyCheckoutEnabled ? billing.askAllowance : undefined;
  const sharedAsk = billing.enabled && billing.plan === 'free' && balance?.viaFamily === true &&
    balance.day === new Date().toISOString().slice(0, 10);
  // Do not keep a previous day's balance on screen during checkout or suspension.
  useEffect(() => {
    if (!balance) return;
    const clear = () => setBilling(last => {
      if (!last.enabled || last.askAllowance !== balance) return last;
      return { ...last, askAllowance: undefined };
    });
    const expire = () => {
      if (document.visibilityState !== 'visible' || balance.day !== new Date().toISOString().slice(0, 10)) clear();
    };
    const timer = window.setTimeout(clear, Math.max(0, Date.parse(balance.day + 'T00:00:00Z') + 86400000 - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [balance]);
  const checkoutPaused = billing.enabled && !dailyAsk;
  const askLimit = (n: number) => text(
    n === 1 ? '1 Ask SOLAPATH request per day' : `${n} Ask SOLAPATH requests per day`,
    n === 1 ? '1 consulta diaria en Pregunta a SOLAPATH' : `${n} consultas diarias en Pregunta a SOLAPATH`
  );
  const receiptCheck = billing.enabled && !stagingFamilyCheckoutEnabled ? billing.receiptCheck : undefined;
  const needsReview = Boolean(review) || receiptProblem || reviewUnavailable || Boolean(receiptCheck);
  const canPurchase = !!dailyAsk && !needsReview;
  const checkoutLabel = () => {
    if (unavailable) return text('Plan unavailable', 'Plan no disponible');
    if (reviewUnavailable) return text('Checkout unavailable', 'Compra no disponible');
    if (checkoutPaused) return text('New purchases paused', 'Compras nuevas en pausa');
    if (billing.enabled && needsReview) return text('Review purchase below', 'Revisa la compra abajo');
    if (!canPurchase) return text('Subscriptions coming soon', 'Suscripciones próximamente');
    return purchaseBusy ? text('Processing…', 'Procesando…') : text('Continue with Apple', 'Continuar con Apple');
  };
  const checkoutHint = unavailable || reviewUnavailable
    ? text('Refresh plan details to try again.', 'Actualiza los detalles del plan para volver a intentarlo.')
    : billing.enabled && needsReview
      ? text('Check receipts or manage your subscription below.', 'Verifica los recibos o administra tu suscripción abajo.')
      : checkoutPaused ? text('You can still restore a previous purchase.', 'Aún puedes restaurar una compra anterior.') : null;
  const reviewMessage = review?.outcome === 'pending'
    ? text('Apple is still processing your purchase. Do not buy again.', 'Apple todavía está procesando tu compra. No vuelvas a comprar.')
    : review?.outcome === 'verified'
      ? text('Receipt verified. Check Apple subscriptions for a scheduled plan change. Do not buy again.', 'Recibo verificado. Consulta las suscripciones de Apple para ver si hay un cambio de plan programado. No vuelvas a comprar.')
      : review ? text('We could not confirm your purchase. Check receipts before restoring. Do not buy again.', 'No pudimos confirmar tu compra. Verifica los recibos antes de restaurar. No vuelvas a comprar.') : '';
  const ios = Capacitor.getPlatform() === 'ios';
  useEffect(() => {
    if (!ios || stagingFamilyCheckoutEnabled) return;
    return onCustomerBillingRefresh(() => setAttempt(n => n + 1));
  }, [ios]);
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
      // A transport may ignore abort. Release the screen even if the
      // preview has not settled, without discarding verified daily usage.
      const abort = new AbortController();
      let previewTimer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        previewTimer = setTimeout(() => {
          reject(new Error('preview_unavailable'));
          abort.abort();
        }, 15000);
      });
      const { data, error } = await Promise.race([
        supabase.rpc('get_my_membership_preview_status').abortSignal(abort.signal),
        deadline,
      ]).finally(() => clearTimeout(previewTimer));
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
    const billingStatus = loadCustomerBillingStatus(() => active && document.visibilityState === 'visible')
      .then(value => { if (active) setBilling(value); });
    Promise.allSettled([status, catalog, billingStatus]).then(() => { clearTimeout(timer); if (active) setLoading(false); });
    return () => { active = false; clearTimeout(timer); };
  }, [attempt, ios]);
  // Expiry and server-side recovery can occur without a StoreKit event.
  // Only re-read billing while this screen is visible and idle.
  useEffect(() => {
    // Keep a transient failed read eligible for the next visible poll.
    // A deliberate server disable still stops polling.
    if (!ios || stagingFamilyCheckoutEnabled || (!billing.enabled && !billing.unavailable) || loading || purchaseBusy) return;
    let revision = 0;
    let timer: number | undefined;
    const cancel = () => {
      revision++;
      window.clearTimeout(timer);
    };
    const schedule = () => {
      cancel();
      if (document.visibilityState !== 'visible') return;
      const started = revision;
      const current = () => revision === started && document.visibilityState === 'visible';
      timer = window.setTimeout(async () => {
        if (!current()) return;
        const result = await loadCustomerBillingStatus(current);
        if (current()) setBilling(result);
      }, 60000);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [attempt, ios, billing, loading, purchaseBusy]);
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
  const reviewAppleSubscriptions = async () => {
    setLinkError(false);
    try {
      await Browser.open({ url: 'https://apps.apple.com/account/subscriptions' });
      if (review && checkedReview === review.id) setOpenedReview(review.id);
    } catch { setLinkError(true); }
  };
  const clearReview = async () => {
    if (!review || purchaseBusy || loading || receiptProblem || checkedReview !== review.id ||
      openedReview !== review.id || confirmReview !== review.id) return;
    setPurchaseBusy(true);
    try {
      setAcknowledged(false);
      await dismissCheckoutReview(review.id);
      setPurchaseNotice(text('Reminder cleared on this device. Your subscription is unchanged.', 'Se borró el recordatorio en este dispositivo. Tu suscripción sigue igual.'));
    } catch {
      setPurchaseNotice(text('Could not clear this reminder. Refresh plan details.', 'No se pudo borrar el recordatorio. Actualiza los detalles del plan.'));
    } finally {
      setConfirmReview(null); setCheckedReview(null); setOpenedReview(null);
      setPurchaseBusy(false); setAttempt(n => n + 1);
    }
  };
  const pendingQuote = useRef<symbol | null>(null);
  useEffect(() => {
    const clear = () => { pendingQuote.current = null; };
    document.addEventListener('visibilitychange', clear);
    return () => { clear(); document.removeEventListener('visibilitychange', clear); };
  }, [attempt]);
  const checkout = async (product: AppleProduct) => {
    if (!billing.enabled || !dailyAsk || !canPurchase || purchaseBusy || loading || pendingQuote.current) return;
    const stamp = Symbol();
    pendingQuote.current = stamp;
    setPurchaseBusy(true); setPurchaseNotice(''); setAcknowledged(false);
    try {
      const shown = { ...product };
      const owner = await recheckMembershipQuote(product);
      const current = () => pendingQuote.current === stamp && document.visibilityState !== 'hidden';
      if (!current()) throw new Error('quote_unavailable');
      const result = await purchaseCustomerMembership(shown.id, dailyAsk, owner, current, shown, {
        plan: billing.plan, shared: sharedAsk, balanceDay: balance?.day, balanceLimit: balance?.limit,
      });
      if (result === 'cancelled') setPurchaseNotice(text('Purchase cancelled.', 'Compra cancelada.'));
      else if (result === 'verified') setAcknowledged(true);
    } catch (error) {
      if (error instanceof Error && ['billing_disabled','plan_unavailable','sign_in_required','account_changed'].includes(error.message)) {
        setPurchaseNotice(text('Refresh plan details for the current account.', 'Actualiza los detalles del plan de la cuenta actual.'));
      } else if (error instanceof Error && error.message === 'review_unavailable') {
        setPurchaseNotice(text('Could not save the purchase check. Checkout did not open. Please try again later.', 'No se pudo guardar la comprobación. La compra no se inició. Inténtalo más tarde.'));
      } else if (error instanceof Error && error.message === 'quote_changed') {
        setPurchaseNotice(text('Apple updated the price or offer. Review the new details before continuing.',
          'Apple actualizó el precio o la oferta. Revisa los nuevos detalles antes de continuar.'));
      } else if (error instanceof Error && error.message === 'quote_unavailable') {
        setPurchaseNotice(text('Could not confirm the Apple price. Checkout did not open. Refresh plan details.',
          'No pudimos confirmar el precio de Apple. La compra no se inició. Actualiza los detalles del plan.'));
      } else if (error instanceof Error && error.message === 'checkout_balance_unconfirmed') {
        setPurchaseNotice(text('We could not confirm your daily Ask limit. Checkout did not open. Refresh plan details.',
          'No pudimos confirmar tu límite diario de consultas. La compra no se inició. Actualiza los detalles del plan.'));
      } else if (error instanceof Error && error.message === 'checkout_access_changed') {
        setPurchaseNotice(text('Your plan or shared access changed. Review your access before trying again.',
          'Tu plan o acceso compartido cambió. Revisa tu acceso antes de volver a intentarlo.'));
      } else if (error instanceof Error && error.message === 'checkout_terms_changed') {
        setPurchaseNotice(text('Plan limits changed. Review the updated limits before continuing.', 'Los límites cambiaron. Revisa los nuevos límites antes de continuar.'));
      } else if (error instanceof Error && error.message === 'checkout_not_started') {
        setPurchaseNotice(text('Apple checkout did not open. Review the plan details before trying again.',
          'No se abrió la compra de Apple. Revisa los detalles del plan antes de volver a intentarlo.'));
      } else if (error instanceof Error && error.message === 'checkout_interrupted') {
        setPurchaseNotice(text('Apple sent a purchase update. Checkout did not open.', 'Apple envió una actualización de compra. No se inició la compra.'));
      } else if (error instanceof Error && ['checkout_paused','checkout_review','receipt_check_required'].includes(error.message)) {
        // The refreshed status owns these warnings, including their removal.
        return;
      } else {
        setPurchaseNotice(text('Check receipts before trying again.', 'Verifica los recibos antes de volver a intentarlo.'));
      }
    } finally {
      if (pendingQuote.current === stamp) pendingQuote.current = null;
      setPurchaseBusy(false); setAttempt(n => n + 1);
    }
  };
  const recoverPurchases = async (syncWithApple: boolean) => {
    if (!billing.enabled || stagingFamilyCheckoutEnabled || purchaseBusy || loading) return;
    setPurchaseBusy(true); setPurchaseNotice(''); setAcknowledged(false);
    try {
      setCheckedReview(null); setOpenedReview(null); setConfirmReview(null);
      const result = await restoreCustomerMembership(syncWithApple);
      if (review && !result.unresolved) setCheckedReview(review.id);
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
  return <div className="app-container bg-ink-950 bg-parchment min-h-screen nav-safe-padding [overflow-wrap:anywhere]">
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
        {showExpiryTools && stagingPlan ? <p className="text-sm text-ivory-300" data-testid="staging-membership-plan">
          {stagingRenewalPending
            ? text('Checking Sandbox subscription…', 'Comprobando la suscripción de prueba…')
            : <>{text('Sandbox plan:', 'Plan de prueba:')} {stagingPlan.familyAccess ? text('Family Monthly', 'Familiar mensual') : text('Free', 'Gratis')}</>}
        </p> : sharedAsk ? <p className="text-sm text-ivory-100">{text(
          'Your personal plan is Free. A shared Family plan gives you Deep Study and your own Ask allowance. You don’t need a separate purchase for those benefits while sharing is active.',
          'Tu plan personal es Gratis. Un plan Familia compartido te da acceso al estudio profundo y a tu propio límite de consultas. Mientras tengas acceso compartido, no necesitas otra compra para usar esas funciones.'
        )}</p> : billing.enabled ? <p className="text-sm text-ivory-300">{text('Verified paid plan:', 'Plan de pago verificado:')} {billing.plan === 'family' ? text('Family', 'Familia') : billing.plan === 'personal_plus' ? 'Personal Plus' : text('Free', 'Gratis')}</p> : unavailable ? <p role="status" className="text-sm text-ivory-300">{text('We couldn’t check your plan. Refresh plan details to try again.', 'No pudimos consultar tu plan. Actualiza los detalles del plan para volver a intentarlo.')}</p> : <p className="text-sm text-ivory-300">{text('Paid memberships are not available yet. Your current access continues, and viewing these plans does not start a trial or charge.', 'Las membresías de pago aún no están disponibles. Tu acceso actual continúa y ver estos planes no inicia una prueba ni un cobro.')}</p>}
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
        {showExpiryTools && stagingPlan?.deviceTestAvailable && <button type="button" className="btn-secondary"
          disabled={startingExpiry} onClick={() => void beginExpiryTest()}>
          {startingExpiry ? text('Starting test…', 'Iniciando prueba…') : text('Start 90-second expiry test', 'Iniciar prueba de 90 segundos')}
        </button>}
        {showExpiryTools && expiryStartError && <p role="status">{text('The expiry test could not start. Refresh plan details to check its status.', 'No se pudo iniciar la prueba. Actualiza los detalles del plan para consultar su estado.')}</p>}
        {(access?.owner || access?.subscription || access?.translation) && <p className="text-sm text-ivory-300">{text('Complimentary access does not automatically become paid and does not cancel an existing Apple subscription.', 'El acceso gratuito no se convierte automáticamente en acceso de pago ni cancela una suscripción existente de Apple.')}</p>}
        <p className="text-xs text-ivory-500">{text('Church grants cover the church’s plan, not members’ personal subscriptions.', 'Las concesiones para iglesias cubren el plan de la iglesia, no las suscripciones personales de sus miembros.')}</p>
      </section>
      <h2 className="font-serif text-2xl text-ivory-100">{billing.enabled || unavailable ? text('Membership plans', 'Planes de membresía') : text('Upcoming plans', 'Próximos planes')}</h2>
      {billing.enabled && billing.balanceConflict && !stagingFamilyCheckoutEnabled &&
        <p role="status" className="text-sm text-ivory-100">{text(
          'We couldn’t confirm your daily limit. Tap Refresh plan details before sending another question.',
          'No pudimos confirmar tu límite diario. Toca Actualizar detalles de los planes antes de enviar otra consulta.'
        )}</p>}
      {balance && balance.day === new Date().toISOString().slice(0, 10) &&
        <p className="text-sm text-ivory-100">{text(
          `Ask and reflections today · ${balance.remaining} of ${balance.limit} requests left`,
          `Consultas y reflexiones de hoy · Quedan ${balance.remaining} de ${balance.limit} solicitudes`
        )}</p>}
      {(dailyAsk || balance) && <p className="text-sm text-ivory-300">{text(
        'Ask and AI responses to your daily reflections share one limit. It resets at 00:00 UTC. Each accepted request counts against your account, even if no answer arrives. Switching plans keeps today’s count.',
        'Las consultas y las respuestas de IA a tus reflexiones diarias comparten un límite. Se restablece a las 00:00 UTC. Cada consulta aceptada se descuenta de tu límite por cuenta, incluso sin respuesta. Si cambias de plan, se conserva el recuento de hoy.'
      )}</p>}
      <div className="grid grid-cols-2 gap-2" aria-label={text('Billing interval', 'Período de facturación')}>
        {[false, true].map(value => <button type="button" key={String(value)} disabled={purchaseBusy} aria-pressed={annual === value} onClick={() => setAnnual(value)} className={`p-3 rounded-xl border text-sm ${annual === value ? 'border-gold-400 bg-gold-500/10 text-ivory-100' : 'border-ink-700 text-ivory-300'}`}>{value ? text('Yearly', 'Anual') : text('Monthly', 'Mensual')}</button>)}
      </div>
      <section className="premium-card p-5 space-y-2">
        <h3 className="font-serif text-2xl text-ivory-100">{text('Free', 'Gratis')}</h3>
        {dailyAsk && <p className="text-sm text-ivory-100">{askLimit(dailyAsk.free)}</p>}
        <p className="text-sm text-ivory-300">{text('Bible reading, personal prayer, manual sermon notes, and participation in features provided by your church.', 'Lectura de la Biblia, oración personal, notas manuales de sermones y participación en las funciones que ofrece tu iglesia.')}</p>
      </section>
      {(['plus', 'family'] as const).map(plan => {
        const product = products.find(p => p.id === `com.rfgforge.solapath.${plan}.${annual ? 'annual' : 'monthly'}`);
        const trial = canPurchase && product?.trialPeriodCount === 1 && appleTrialStatus(product).trialAvailable;
        const paidIntro = canPurchase && product ? paidIntroText(product, annual, es) : null;
        const otherTrial = canPurchase && product ? otherTrialText(product, annual, es) : null;
        const offerText = paidIntro ?? otherTrial ?? (trial && product
          ? text(`7 days free, then ${product.price} per ${annual ? 'year' : 'month'} unless you cancel.`,
            `7 días gratis. Después, ${product.price} al ${annual ? 'año' : 'mes'} salvo que canceles.`)
          : canPurchase
            ? text('Check the price and renewal terms with Apple before confirming.', 'Revisa el precio y las condiciones de renovación con Apple antes de confirmar.')
            : text('Trial availability will be confirmed by Apple before checkout.', 'Apple confirmará la disponibilidad de la prueba antes de la compra.'));
        const benefits = plan === 'plus' ? [text('Personalized discipleship and Ask SOLAPATH', 'Discipulado personalizado y Pregunta a SOLAPATH'), text('Deep Study for Bible questions', 'Estudio profundo para preguntas bíblicas')] : [text('Everything in Personal Plus', 'Todo lo que incluye Personal Plus'), text('Shared family discipleship and catechism', 'Discipulado familiar compartido y catecismo'), text('Parent-guided child profiles', 'Perfiles infantiles guiados por los padres')];
        const planName = plan === 'plus' ? 'Personal Plus' : text('Family', 'Familia');
        const priceText = product ? `${product.price} ${annual ? text('per year, billed annually', 'al año, con cobro anual') : text('per month', 'al mes')}` : loading ? text('Loading price…', 'Cargando precio…') : text('Price unavailable', 'Precio no disponible');
        const detailsId = `${offerId}-${plan}`;
        return <section key={plan} className="premium-card p-5 space-y-3">
          <h3 className="font-serif text-2xl text-ivory-100">{planName}</h3>
          <p className="text-ivory-100 font-medium">{priceText}</p>
          {dailyAsk && <p className="text-sm text-ivory-100">{askLimit(plan === 'plus' ? dailyAsk.personal_plus : dailyAsk.family)}</p>}
          <ul className="space-y-2 text-sm text-ivory-300">{benefits.map(benefit => <li key={benefit} className="flex gap-2"><Check size={16} className="shrink-0 text-gold-300 mt-0.5" />{benefit}</li>)}</ul>
          {plan === 'family' && <p className="text-sm text-ivory-300">{text(
            'Joining a household does not start paid access. Both adults need an eligibility review. The invited adult must accept a separate invitation to share the plan.',
            'Unirte al hogar no activa el acceso de pago. Ambos adultos deben pasar una revisión de elegibilidad. El adulto invitado debe aceptar otra invitación para compartir el plan.'
          )}</p>}
          <p id={detailsId} className="text-sm text-ivory-300">{checkoutHint ?? offerText}</p>
          <button type="button" aria-label={`${checkoutLabel()}, ${planName}, ${priceText}`} aria-describedby={detailsId}
            disabled={!canPurchase || !product || loading || purchaseBusy} onClick={() => { if (canPurchase && product) void checkout(product); }} className="w-full rounded-xl border border-ink-700 p-3 text-ivory-300 disabled:cursor-not-allowed">{checkoutLabel()}</button>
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
        {receiptCheck && <p role="status" className="text-sm text-ivory-300">{receiptCheck === 'unfinished'
          ? text('There is an unverified purchase. Check receipts before buying again.', 'Hay una compra sin verificar. Verifica los recibos antes de volver a comprar.')
          : text('We couldn’t check Apple purchases. Check receipts or refresh plan details before buying again.', 'No pudimos consultar las compras de Apple. Verifica los recibos o actualiza los detalles del plan antes de volver a comprar.')}</p>}
        {!stagingFamilyCheckoutEnabled && reviewUnavailable && <p role="status" className="text-sm text-ivory-300">{text('We couldn’t read your purchase reminder. Refresh plan details to retry. You can still check receipts or restore.', 'No pudimos leer el recordatorio de compra. Actualiza los detalles del plan. Aún puedes verificar recibos o restaurar compras.')}</p>}
        {!stagingFamilyCheckoutEnabled && reviewMessage && <p role="status" className="text-sm text-ivory-300">{reviewMessage}</p>}
        {!stagingFamilyCheckoutEnabled && acknowledged && !review && billing.enabled && !loading && !reviewUnavailable && <p role="status" className="text-sm text-ivory-300">{text('Receipt verified. Check Apple subscriptions for your billing dates.', 'Recibo verificado. Consulta tus fechas de cobro en las suscripciones de Apple.')}</p>}
        {!stagingFamilyCheckoutEnabled && purchaseNotice && <p role="status" className="text-sm text-ivory-300">{purchaseNotice}</p>}
        <button type="button" className="btn-secondary" onClick={() => void reviewAppleSubscriptions()}>{text('Manage Apple subscriptions', 'Administrar suscripciones de Apple')}</button>
        {!stagingFamilyCheckoutEnabled && review && !receiptProblem && checkedReview === review.id && (
          <div className="space-y-2 text-sm text-ivory-300">
            {openedReview !== review.id ? <p>{text('Use Manage Apple subscriptions above to check for a pending purchase or scheduled change.', 'Usa Administrar suscripciones de Apple para consultar si hay una compra pendiente o un cambio programado.')}</p>
              : confirmReview !== review.id ? <button type="button" className="btn-secondary" disabled={purchaseBusy || loading} onClick={() => setConfirmReview(review.id)}>{text('Review this reminder', 'Revisar este recordatorio')}</button>
              : <>
                <p>{text('Keep this reminder if you are unsure. Clearing it only allows another checkout on this device. It won’t buy or cancel anything.', 'Si tienes dudas, conserva el recordatorio. Borrarlo solo permite iniciar otra compra en este dispositivo. No compra ni cancela nada.')}</p>
                <button type="button" className="btn-secondary" disabled={purchaseBusy} onClick={() => setConfirmReview(null)}>{text('Keep reminder', 'Conservar recordatorio')}</button>
                <button type="button" className="btn-secondary" disabled={purchaseBusy || loading} onClick={() => void clearReview()}>{text('I confirmed nothing is pending. Clear reminder', 'Confirmé que no hay nada pendiente. Borrar recordatorio')}</button>
              </>}
          </div>
        )}
        <p className="text-sm text-ivory-300">{text('Deleting your SOLAPATH account does not cancel an Apple subscription. To avoid future renewal charges, cancel through Apple. You may still delete your account without waiting for the subscription to expire.', 'Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple. Para evitar futuros cobros de renovación, cancélala con Apple. Puedes eliminar tu cuenta sin esperar a que venza la suscripción.')}</p>
        <p className="text-sm text-ivory-300">{text('If you have an active purchase but cannot access it, sign in to the original SOLAPATH account and use the Apple Account used for the purchase. Restore when available; do not buy again to resolve a verification problem.', 'Si tienes una compra activa pero no puedes acceder a ella, inicia sesión en la cuenta original de SOLAPATH y usa la cuenta de Apple con la que compraste. Restaura la compra cuando esté disponible; no vuelvas a comprar para resolver un problema de verificación.')}</p>
        <button type="button" className="btn-secondary" onClick={() => void open('https://support.apple.com/118223')}>{text('Request an Apple refund', 'Solicitar un reembolso a Apple')}</button>
      </section>
      <nav aria-label={text('Support and policies', 'Ayuda y políticas')} className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <button type="button" className="min-h-[44px] underline text-ivory-300" onClick={() => void open('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')}>{text('Apple standard terms', 'Términos estándar de Apple')}</button>
        <button type="button" className="min-h-[44px] underline text-ivory-300" onClick={() => void open('https://solapath.app/terms')}>{text('SOLAPATH terms', 'Términos de SOLAPATH')}</button>
        <button type="button" className="min-h-[44px] underline text-ivory-300" onClick={() => { setLinkError(false); void openPrivacyPolicy().catch(() => setLinkError(true)); }}>{text('Privacy policy', 'Política de privacidad')}</button>
        <button type="button" className="min-h-[44px] underline text-ivory-300" onClick={() => void open('https://solapath.app/support')}>{text('SOLAPATH support', 'Ayuda de SOLAPATH')}</button>
        <button type="button" className="min-h-[44px] underline text-ivory-300" onClick={() => void open('https://solapath.app/delete-data')}>{text('How to delete your data', 'Cómo eliminar tus datos')}</button>
      </nav>
      {linkError && <p role="alert" className="text-sm text-ivory-300">{text('Could not open the link. Please try again.', 'No se pudo abrir el enlace. Inténtalo de nuevo.')}</p>}
    </main>
  </div>;
}
