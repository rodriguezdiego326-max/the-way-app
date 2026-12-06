import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type Control = { paused: boolean; generation: string; changed_at: string; production_email_enabled: false; production_push_enabled: false };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isControl(v: unknown): v is Control {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return typeof c.paused === 'boolean' && typeof c.generation === 'string' && uuid.test(c.generation)
    && typeof c.changed_at === 'string' && Number.isFinite(Date.parse(c.changed_at))
    && c.production_email_enabled === false && c.production_push_enabled === false;
}

export default function AdminCampaignPausePanel() {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [control, setControl] = useState<Control | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [resumeConfirmed, setResumeConfirmed] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState<string | null>(null);
  const request = useRef(0);
  const lock = useRef(false);
  const run = useCallback(async (action: 'status' | 'pause' | 'resume', observed?: Control | null, confirmed = false) => {
    if (lock.current || (action === 'resume' && (!observed?.paused || !confirmed))) return;
    lock.current = true;
    const ticket = ++request.current;
    setBusy(true);
    setError(false);
    setResumeConfirmed(false);
    try {
      const response = action === 'status'
        ? await supabase.rpc('communication_global_status')
        : await supabase.rpc('communication_global_set_paused', {
            p_paused: action === 'pause', p_expected_generation: observed?.generation ?? null, p_confirm: true,
          });
      if (ticket !== request.current) return;
      if (response.error || !isControl(response.data) || (action !== 'status' && response.data.paused !== (action === 'pause'))) throw new Error('unconfirmed control');
      setControl(response.data);
      setVerifiedAt(new Date().toISOString());
    } catch {
      if (ticket !== request.current) return;
      setControl(null);
      setVerifiedAt(null);
      setError(true);
    } finally {
      if (ticket === request.current) { lock.current = false; setBusy(false); }
    }
  }, []);
  useEffect(() => {
    // Read-only refresh on entry, foreground and a bounded visible-page interval.
    // Refresh clears pending resume confirmation; never auto-resume or auto-pause.
    const refresh = () => { if (document.visibilityState === 'visible') void run('status'); };
    refresh();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      request.current += 1;
      lock.current = false;
    };
  }, [run]);
  return <section className="premium-card p-4 space-y-3">
    <h3 className="font-serif text-lg text-ivory-100">{tr('Emergency campaign pause', 'Pausa de emergencia de campañas')}</h3>
    <p className="text-ivory-400 text-sm">{tr('Blocks new administrative campaign execution, including private delivery tests. Welcome emails, onboarding reminders and other transactional messages are unaffected.', 'Bloquea nuevas ejecuciones de campañas administrativas, incluidas las pruebas privadas de envío. Los correos de bienvenida, recordatorios de incorporación y otros mensajes transaccionales no se ven afectados.')}</p>
    <p className="text-ivory-400 text-xs">{tr('Previously published announcements remain visible. External sends already claimed may complete; they cannot be recalled. Production marketing email and push remain locked even after resume.', 'Los anuncios ya publicados siguen visibles. Los envíos externos ya reclamados pueden completarse; no se pueden retirar. El correo comercial y push de producción siguen bloqueados incluso después de reanudar.')}</p>
    <button type="button" disabled={busy} className="btn-secondary w-full" onClick={() => void run('status')}>{busy ? tr('Working…', 'Procesando…') : tr('Refresh campaign control status', 'Actualizar estado de controles de campaña')}</button>
    {control ? <div role="status" className="rounded-xl bg-ink-900 p-3 space-y-1">
      <p className="text-ivory-100 font-medium">{control.paused ? tr('Campaigns paused', 'Campañas pausadas') : tr('Campaign controls available — separate authorization required', 'Controles de campaña disponibles — se requiere autorización separada')}</p>
      <p className="text-ivory-500 text-xs">{tr('Last changed (UTC)', 'Último cambio (UTC)')}: {new Date(control.changed_at).toISOString()}</p>
      {verifiedAt && <p className="text-ivory-500 text-xs">{tr('Last verified on this device (UTC)', 'Última verificación en este dispositivo (UTC)')}: {new Date(verifiedAt).toISOString()}</p>}
      {busy && <p className="text-ivory-400 text-xs">{tr('Checking status…', 'Verificando estado…')}</p>}
    </div> : <p className="text-ivory-400 text-sm">{tr('Pause status not verified.', 'Estado de pausa no verificado.')}</p>}
    <p className="text-ivory-500 text-xs">{tr('Status refreshes when you open this screen, return to it, or every 30 seconds while visible. Refreshing clears any pending resume confirmation.', 'El estado se actualiza al abrir esta pantalla, al volver a ella o cada 30 segundos mientras esté visible. La actualización borra cualquier confirmación de reanudación pendiente.')}</p>
    <div className="rounded-xl bg-ink-900 p-3 text-sm space-y-1"><p className="text-ivory-200">{tr('Production marketing email: locked', 'Correo comercial en producción: bloqueado')}</p><p className="text-ivory-200">{tr('Production push: locked', 'Push en producción: bloqueado')}</p><p className="text-ivory-500 text-xs">{tr('Resuming controls does not unlock either channel.', 'Reanudar los controles no desbloquea ninguno de los canales.')}</p></div>
    {error && <p role="alert" className="text-red-400 text-sm">{tr('Action or status could not be confirmed. Refresh before resuming. The backend may not be installed or your MFA session may need verification.', 'No se pudo confirmar la acción o el estado. Actualiza antes de reanudar. Es posible que el servidor no esté instalado o que tu sesión MFA requiera verificación.')}</p>}
    <button type="button" disabled={busy} className="btn-secondary w-full border border-red-700 text-red-300" onClick={() => void run('pause')}>{tr('Pause administrative campaigns now', 'Pausar campañas administrativas ahora')}</button>
    {control?.paused && <>
      <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={resumeConfirmed} disabled={busy} onChange={e => setResumeConfirmed(e.target.checked)}/>{tr('I confirm resuming campaign controls only. Existing authorizations stay cleared. A new review or authorization is required before execution.', 'Confirmo reanudar solo los controles de campaña. Las autorizaciones anteriores siguen anuladas. Se requiere una nueva revisión o autorización antes de ejecutar.')}</label>
      <button type="button" disabled={busy || !resumeConfirmed} className="btn-primary w-full disabled:opacity-50" onClick={() => void run('resume', control, resumeConfirmed)}>{tr('Resume campaign controls', 'Reanudar controles de campaña')}</button>
    </>}
  </section>;
}
