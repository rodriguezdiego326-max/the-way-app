import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

type Channel = 'in_app' | 'email' | 'push';
type Preferences = Record<Channel, boolean>;
type EmailStatus = { eligible: boolean; email_opted_in: boolean; confirmed_address: boolean; production_delivery_enabled: false };
function validEmailStatus(value: unknown): value is EmailStatus {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.eligible === 'boolean' && typeof row.email_opted_in === 'boolean' && typeof row.confirmed_address === 'boolean' && row.production_delivery_enabled === false;
}
const channels: Channel[] = ['in_app', 'email', 'push'];

function valid(value: unknown): value is Preferences {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return channels.every(key => typeof row[key] === 'boolean');
}

export default function AnnouncementPreferences() {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [emailStatus,setEmailStatus] = useState<EmailStatus|null>(null);
  const [confirmEmail,setConfirmEmail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc('communication_preferences_get');
        if (error || !valid(data)) throw new Error('invalid preferences');
        const email = await supabase.rpc('communication_email_enrollment_status');
        if (email.error || !validEmailStatus(email.data)) throw new Error('email status unavailable');
        if (active) { setPrefs(data); setEmailStatus(email.data); setFailed(false); }
      } catch {
        if (active) { setPrefs(null); setEmailStatus(null); setFailed(true); }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [reload]);

  async function toggle(channel: Channel) {
    if (!prefs || lock.current || loading || failed) return;
    lock.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('communication_preferences_set', { p_channel: channel, p_opted_in: !prefs[channel] });
      if (error || !valid(data)) throw new Error('save failed');
      const email = await supabase.rpc('communication_email_enrollment_status');
      if (email.error || !validEmailStatus(email.data)) throw new Error('email status unavailable');
      setPrefs(data);setEmailStatus(email.data);setConfirmEmail(false);
    } catch {
      setPrefs(null);setEmailStatus(null);setConfirmEmail(false);
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function enrollEmail() {
    if (!prefs?.email || !emailStatus?.confirmed_address || !confirmEmail || lock.current || loading || failed) return;
    lock.current=true;setBusy(true);setConfirmEmail(false);
    try {
      const {data,error}=await supabase.rpc('communication_email_enroll',{p_confirm:true});
      if(error||!validEmailStatus(data)||!data.eligible)throw new Error('enrollment unavailable');
      setEmailStatus(data);
    }catch{setEmailStatus(null);setPrefs(null);setFailed(true);}
    finally{lock.current=false;setBusy(false);}
  }

  const labels: Record<Channel, string> = {
    in_app: tr('In-app announcements', 'Anuncios en la aplicación'),
    email: tr('Email announcements', 'Anuncios por correo electrónico'),
    push: tr('Push announcements', 'Anuncios por notificaciones push'),
  };

  return <section className="premium-card p-5 mt-4" aria-label={tr('SOLAPATH announcements', 'Anuncios de SOLAPATH')}>
    <p className="ui-label mb-2">{tr('SOLAPATH announcements', 'Anuncios de SOLAPATH')}</p>
    <p className="text-ivory-400 text-xs leading-relaxed">{tr('Optional app updates and announcements. Choose each channel separately. You can withdraw consent at any time. This does not change Family or Circle alerts.', 'Actualizaciones y anuncios opcionales. Elige cada canal por separado. Puedes retirar tu consentimiento en cualquier momento. Esto no cambia las alertas de Familia ni de Círculos.')}</p>
    <p className="text-ivory-500 text-xs mt-2">{tr('In-app announcements may be published separately. Production email and push delivery are not active yet. Push also requires phone alerts and device permission.', 'Los anuncios en la aplicación pueden publicarse por separado. El correo y push en producción aún no están activos. Push también requiere alertas del teléfono y permiso del dispositivo.')}</p>
    {loading && <p role="status" className="text-ivory-400 text-sm mt-3">{tr('Loading preferences…', 'Cargando preferencias…')}</p>}
    {failed && <div role="alert" className="mt-3"><p className="text-red-400 text-xs">{tr('Could not confirm your preferences. Reload to check the saved state.', 'No se pudieron confirmar tus preferencias. Recarga para verificar lo guardado.')}</p><button type="button" disabled={busy || loading} className="btn-secondary w-full mt-2" onClick={() => { setLoading(true); setFailed(false); setReload(n => n + 1); }}>{tr('Retry', 'Reintentar')}</button></div>}
    {!loading && !failed && prefs && <ul className="divide-y divide-ink-700 mt-3">
      {channels.map(channel => <li className="flex items-center justify-between py-4 gap-4" key={channel}>
        <span className="text-ivory-100 text-sm">{labels[channel]}</span>
        <button type="button" role="switch" aria-label={labels[channel]} aria-checked={prefs[channel]} disabled={busy} onClick={() => void toggle(channel)}
          className={`relative w-12 h-7 rounded-full shrink-0 transition-colors disabled:opacity-50 ${prefs[channel] ? 'bg-gold-500' : 'bg-ink-700'}`}>
          <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${prefs[channel] ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
      </li>)}
    </ul>}
    {!loading&&!failed&&prefs&&emailStatus&&<div className="mt-4 border-t border-ink-700 pt-4 space-y-3">
      <p className="text-ivory-100 text-sm font-medium">{tr('Production email enrollment','Suscripción a correos en producción')}</p>
      <p className="text-ivory-400 text-xs">{tr('Production email requires explicit consent for your currently confirmed account address. Turning off Email announcements revokes it. Account and security emails are separate.','El correo en producción requiere consentimiento explícito para la dirección confirmada de tu cuenta. Desactivar los anuncios por correo revoca el consentimiento. Los correos de cuenta y seguridad son independientes.')}</p>
      <p className="text-ivory-300 text-sm">{emailStatus.eligible?tr('Confirmed email enrollment','Suscripción de correo confirmada'):!emailStatus.confirmed_address?tr('A confirmed account email is required','Se requiere un correo de cuenta confirmado'):!prefs.email?tr('Email announcements are off','Los anuncios por correo están desactivados'):tr('Confirmation required for production email','Se requiere confirmación para correo en producción')}</p>
      {prefs.email&&emailStatus.confirmed_address&&!emailStatus.eligible&&<>
        <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={confirmEmail} disabled={busy} onChange={e=>setConfirmEmail(e.target.checked)}/>{tr('I agree to receive optional SOLAPATH announcements at my confirmed email address. I can unsubscribe at any time.','Acepto recibir anuncios opcionales de SOLAPATH en mi dirección de correo confirmada. Puedo cancelar la suscripción en cualquier momento.')}</label>
        <button type="button" disabled={busy||!confirmEmail} className="btn-secondary w-full disabled:opacity-50" onClick={()=>void enrollEmail()}>{tr('Confirm email enrollment','Confirmar suscripción por correo')}</button>
      </>}
      <p className="text-ivory-500 text-xs">{tr('Production email remains locked. Confirmation does not send a message.','El correo en producción sigue bloqueado. La confirmación no envía mensajes.')}</p>
    </div>}
  </section>;
}
