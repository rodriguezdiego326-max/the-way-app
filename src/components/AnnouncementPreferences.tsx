import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

type Channel = 'in_app' | 'email' | 'push';
type Preferences = Record<Channel, boolean>;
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
        if (active) { setPrefs(data); setFailed(false); }
      } catch {
        if (active) { setPrefs(null); setFailed(true); }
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
      setPrefs(data);
    } catch {
      setPrefs(null);
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const labels: Record<Channel, string> = {
    in_app: tr('In-app announcements', 'Anuncios en la aplicación'),
    email: tr('Email announcements', 'Anuncios por correo electrónico'),
    push: tr('Push announcements', 'Anuncios por notificaciones push'),
  };

  return <section className="premium-card p-5 mt-4" aria-label={tr('SOLAPATH announcements', 'Anuncios de SOLAPATH')}>
    <p className="ui-label mb-2">{tr('SOLAPATH announcements', 'Anuncios de SOLAPATH')}</p>
    <p className="text-ivory-400 text-xs leading-relaxed">{tr('Optional app updates and announcements. Choose each channel separately. You can withdraw consent at any time. This does not change Family or Circle alerts.', 'Actualizaciones y anuncios opcionales. Elige cada canal por separado. Puedes retirar tu consentimiento en cualquier momento. Esto no cambia las alertas de Familia ni de Círculos.')}</p>
    <p className="text-ivory-500 text-xs mt-2">{tr('Announcement delivery is not yet active. Push also requires phone alerts and device permission.', 'El envío de anuncios aún no está activo. Las notificaciones push también requieren alertas del teléfono y permiso del dispositivo.')}</p>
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
  </section>;
}
