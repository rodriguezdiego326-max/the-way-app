import { useEffect, useRef, useState } from 'react';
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
  const request = useRef(0);
  const lock = useRef(false);
  useEffect(() => {
    return () => { request.current += 1; lock.current = false; };
  }, []);
  async function run(action: 'status' | 'pause' | 'resume') {
    if (lock.current || (action === 'resume' && (!control?.paused || !resumeConfirmed))) return;
    lock.current = true;
    const ticket = ++request.current;
    setBusy(true);
    setError(false);
    setResumeConfirmed(false);
    try {
      const response = action === 'status'
        ? await supabase.rpc('communication_global_status')
        : await supabase.rpc('communication_global_set_paused', {
            p_paused: action === 'pause', p_expected_generation: control?.generation ?? null, p_confirm: true,
          });
      if (ticket !== request.current) return;
      if (response.error || !isControl(response.data) || (action !== 'status' && response.data.paused !== (action === 'pause'))) throw new Error('unconfirmed control');
      setControl(response.data);
    } catch {
      if (ticket !== request.current) return;
      setControl(null);
      setError(true);
    } finally {
      if (ticket === request.current) { lock.current = false; setBusy(false); }
    }
  }
  return <section className="premium-card p-4 space-y-3">
    <h3 className="font-serif text-lg text-ivory-100">{tr('Emergency campaign pause', 'Pausa de emergencia de campañas')}</h3>
    <p className="text-ivory-400 text-sm">{tr('Blocks new administrative campaign execution, including private delivery tests. Welcome emails, onboarding reminders and other transactional messages are unaffected.', 'Bloquea nuevas ejecuciones de campañas administrativas, incluidas las pruebas privadas de envío. Los correos de bienvenida, recordatorios de incorporación y otros mensajes transaccionales no se ven afectados.')}</p>
    <p className="text-ivory-400 text-xs">{tr('Previously published announcements remain visible. External sends already claimed may complete; they cannot be recalled. Production marketing email and push remain locked even after resume.', 'Los anuncios ya publicados siguen visibles. Los envíos externos ya reclamados pueden completarse; no se pueden retirar. El correo comercial y push de producción siguen bloqueados incluso después de reanudar.')}</p>
    <button type="button" disabled={busy} className="btn-secondary w-full" onClick={() => void run('status')}>{busy ? tr('Working…', 'Procesando…') : tr('Refresh campaign control status', 'Actualizar estado de controles de campaña')}</button>
    {control ? <div role="status" className="rounded-xl bg-ink-900 p-3 space-y-1">
      <p className="text-ivory-100 font-medium">{control.paused ? tr('Campaigns paused', 'Campañas pausadas') : tr('Campaign controls available — separate authorization required', 'Controles de campaña disponibles — se requiere autorización separada')}</p>
      <p className="text-ivory-500 text-xs">{tr('Last changed (UTC)', 'Último cambio (UTC)')}: {new Date(control.changed_at).toISOString()}</p>
    </div> : <p className="text-ivory-400 text-sm">{tr('Pause status not verified.', 'Estado de pausa no verificado.')}</p>}
    {error && <p role="alert" className="text-red-400 text-sm">{tr('Action or status could not be confirmed. Refresh before resuming. The backend may not be installed or your MFA session may need verification.', 'No se pudo confirmar la acción o el estado. Actualiza antes de reanudar. Es posible que el servidor no esté instalado o que tu sesión MFA requiera verificación.')}</p>}
    <button type="button" disabled={busy} className="btn-secondary w-full border border-red-700 text-red-300" onClick={() => void run('pause')}>{tr('Pause administrative campaigns now', 'Pausar campañas administrativas ahora')}</button>
    {control?.paused && <>
      <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={resumeConfirmed} disabled={busy} onChange={e => setResumeConfirmed(e.target.checked)}/>{tr('I confirm resuming campaign controls only. Existing authorizations stay cleared. A new review or authorization is required before execution.', 'Confirmo reanudar solo los controles de campaña. Las autorizaciones anteriores siguen anuladas. Se requiere una nueva revisión o autorización antes de ejecutar.')}</label>
      <button type="button" disabled={busy || !resumeConfirmed} className="btn-primary w-full disabled:opacity-50" onClick={() => void run('resume')}>{tr('Resume campaign controls', 'Reanudar controles de campaña')}</button>
    </>}
  </section>;
}
