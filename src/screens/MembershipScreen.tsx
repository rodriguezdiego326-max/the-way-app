import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { openPrivacyPolicy } from '@/lib/privacyConfig';

type Access = { owner: boolean; subscription: boolean; translation: boolean };
export default function MembershipScreen({ onBack }: { onBack: () => void }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const [access, setAccess] = useState<Access | null>(null);
  const [accessError, setAccessError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [linkError, setLinkError] = useState(false);
  useEffect(() => {
    let active = true;
    setAccess(null); setAccessError(false);
    void Promise.resolve(supabase.rpc('get_my_membership_preview_status').abortSignal(AbortSignal.timeout(15000))).then(({ data, error }) => {
      if (!active) return;
      if (error || !data || ['owner', 'subscription', 'translation'].some(key => typeof data[key] !== 'boolean')) setAccessError(true);
      else setAccess(data as Access);
    }).catch(() => { if (active) setAccessError(true); });
    return () => { active = false; };
  }, [attempt]);
  const open = async (url: string) => {
    setLinkError(false);
    try { await Browser.open({ url }); } catch { setLinkError(true); }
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
        <p className="text-sm text-ivory-300">{accessError ? text('We could not confirm your access. Please retry.', 'No pudimos confirmar tu acceso. Inténtalo de nuevo.') : !access ? text('Checking your access…', 'Consultando tu acceso…') : access.owner ? text('App owner · Full complimentary access', 'Propietario de la aplicación · Acceso completo gratuito') : access.subscription ? text('Complimentary personal subscription access', 'Acceso gratuito a la suscripción personal') : text('No personal subscription grant on file.', 'No hay una concesión de suscripción personal registrada.')}</p>
        {access && !access.owner && access.translation && <p className="text-sm text-ivory-300">{text('Complimentary translation access', 'Acceso gratuito a la traducción')}</p>}
        <p className="text-sm text-ivory-300">{text('Purchases are disabled in this version. Your existing access continues.', 'Las compras están desactivadas en esta versión. Conservas tu acceso actual.')}</p>
        {(access?.owner || access?.subscription || access?.translation) && <p className="text-sm text-ivory-300">{text('Complimentary access does not automatically become paid and does not cancel an existing Apple subscription.', 'El acceso gratuito no se convierte automáticamente en acceso de pago ni cancela una suscripción existente de Apple.')}</p>}
        <p className="text-xs text-ivory-500">{text('Church grants cover the church’s plan, not members’ personal subscriptions.', 'Las concesiones para iglesias cubren el plan de la iglesia, no las suscripciones personales de sus miembros.')}</p>
      </section>
      {accessError && <button type="button" className="btn-secondary" onClick={()=>setAttempt(n=>n+1)}>{text('Retry access check','Volver a consultar el acceso')}</button>}
      <section className="premium-card p-5 space-y-2">
        <button type="button" className="btn-secondary" onClick={() => void open('https://apps.apple.com/account/subscriptions')}>{text('Manage Apple subscriptions', 'Administrar suscripciones de Apple')}</button>
      </section>
      <div className="flex flex-wrap gap-4 text-sm">
        <button type="button" className="underline text-ivory-300" onClick={() => void open('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')}>{text('Apple standard terms', 'Términos estándar de Apple')}</button>
        <button type="button" className="underline text-ivory-300" onClick={() => void openPrivacyPolicy()}>{text('Privacy policy', 'Política de privacidad')}</button>
      </div>
      {linkError && <p role="alert" className="text-sm text-ivory-300">{text('Could not open the link. Please try again.', 'No se pudo abrir el enlace. Inténtalo de nuevo.')}</p>}
    </main>
  </div>;
}
