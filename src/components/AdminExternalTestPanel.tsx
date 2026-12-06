import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { getInstallationId, getPushSystemStatus, isPushSupported } from '@/lib/pushNotifications';

type Props = { draft: { id: string; revision: number; channel: string } | null; blocked: boolean };
type Status = { enabled: boolean; bulk_enabled: false };
type History = { id: string; draft_id: string; draft_revision: number; channel: 'email' | 'push'; language: 'en' | 'es'; status: string; created_at: string };
function validStatus(value: unknown): value is Status {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.enabled === 'boolean' && row.bulk_enabled === false;
}

export default function AdminExternalTestPanel({ draft, blocked }: Props) {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [testLanguage, setTestLanguage] = useState<'en' | 'es'>(language);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ status: string; duplicate: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [s,h] = await Promise.all([supabase.rpc('communication_external_status'),supabase.rpc('communication_external_history')]);
        if (s.error || h.error || !validStatus(s.data) || !Array.isArray(h.data)) throw new Error('load failed');
        if (active) { setStatus(s.data); setHistory(h.data as History[]); setFailed(false); }
      } catch { if (active) { setStatus(null); setFailed(true); } }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [reload]);

  const eligibleDraft = Boolean(draft && draft.revision>0 && (draft.channel==='email' || draft.channel==='push'));
  const canTest = Boolean(eligibleDraft && status?.enabled && !blocked && !busy && !loading && !failed);
  const existing = history.find(item => item.draft_id===draft?.id && item.draft_revision===draft?.revision && item.channel===draft?.channel && item.language===testLanguage);
  function label(state: string) {
    switch(state) {
      case 'accepted': return tr('Provider accepted', 'Aceptado por el proveedor');
      case 'failed': return tr('Failed', 'Fallido');
      case 'blocked': return tr('Blocked before sending', 'Bloqueado antes del envío');
      case 'reserved': return tr('Reserved — not confirmed', 'Reservado — sin confirmar');
      case 'attempting': return tr('In progress — do not resend', 'En curso — no reenviar');
      default: return tr('Unknown — do not resend', 'Desconocido — no reenviar');
    }
  }

  async function perform(kind: 'enable' | 'pause' | 'send') {
    if (lock.current || loading || failed || !status || (blocked && kind!=='pause')) return;
    if (kind==='send' && (!canTest || !draft || !confirmed || existing)) return;
    lock.current=true; setBusy(true); setConfirmed(false); setResult(null); setError(null);
    try {
      if (kind!=='send') {
        const { data, error: rpcError }=await supabase.rpc('communication_external_set_enabled',{p_enabled:kind==='enable'});
        if (rpcError || !validStatus(data)) throw new Error('control');
        setStatus(data);
      } else if (draft) {
        let installation: string | null=null;
        if (draft.channel==='push') {
          if (!isPushSupported() || await getPushSystemStatus()!=='allowed') {setError('device');return;}
          installation=await getInstallationId();
        }
        const {data,error:invokeError}=await supabase.functions.invoke('communication-owner-test',{
          body:{draft_id:draft.id,revision:draft.revision,language:testLanguage,installation_id:installation,confirm:true},
        });
        if (invokeError || !data || data.bulk_enabled!==false || typeof data.status!=='string') {
          setError('send');
        } else {
          setResult({status:data.status,duplicate:data.duplicate===true});
        }
        const h=await supabase.rpc('communication_external_history');
        if (h.error || !Array.isArray(h.data)) throw new Error('history');
        setHistory(h.data as History[]);
      }
    } catch {
      setStatus(null); setFailed(true);
    } finally {lock.current=false;setBusy(false);}
  }

  return <section className="premium-card p-4 space-y-4">
    <div className="flex gap-2 items-center"><ShieldCheck size={20} className="text-gold-400 shrink-0"/><h3 className="font-serif text-lg text-ivory-100">{tr('Controlled email and push tests','Pruebas controladas de correo y push')}</h3></div>
    <p className="text-ivory-400 text-xs leading-relaxed">{tr('External tests go only to your confirmed owner email or the current registered iPhone. Opt in under Notifications first. No audience receives these messages. Bulk delivery is locked.','Las pruebas externas van solo al correo confirmado del propietario o al iPhone registrado actual. Activa el consentimiento en Notificaciones primero. Ninguna audiencia recibe estos mensajes. El envío masivo está bloqueado.')}</p>
    {loading && <p role="status" className="text-ivory-400 text-sm">{tr('Loading external test status…','Cargando estado de pruebas externas…')}</p>}
    {failed && <div role="alert"><p className="text-red-400 text-xs">{tr('Unable to confirm the state. Verify MFA and reload history before any further test.','No se pudo confirmar el estado. Verifica MFA y recarga el historial antes de otra prueba.')}</p><button type="button" className="btn-secondary w-full mt-2" disabled={busy} onClick={()=>{setLoading(true);setFailed(false);setReload(n=>n+1);}}>{tr('Reload','Recargar')}</button></div>}
    {status && <>
      <p role="status" className="text-ivory-200 text-sm">{status.enabled ? tr('External tests enabled','Pruebas externas habilitadas') : tr('External tests paused','Pruebas externas en pausa')}</p>
      <button type="button" className="btn-secondary w-full disabled:opacity-50" disabled={busy || (blocked && !status.enabled)} onClick={()=>void perform(status.enabled?'pause':'enable')}>{status.enabled ? tr('Pause external tests','Pausar pruebas externas') : tr('Enable external tests','Habilitar pruebas externas')}</button>
      <p className="text-ivory-500 text-xs">{tr('Save an Email or Push draft first. Email uses the saved message. Push uses generic private test text. One attempt per saved revision, channel and language. Pausing blocks new claims; it cannot recall a request already sent.','Guarda primero un borrador de correo o push. El correo usa el mensaje guardado. Push usa texto genérico de prueba privada. Un intento por revisión, canal e idioma. La pausa bloquea nuevas solicitudes; no retira un envío ya iniciado.')}</p>
      <label className="block text-ivory-200 text-sm">{tr('Test language','Idioma de prueba')}<select className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" disabled={!canTest} value={testLanguage} onChange={e=>{setTestLanguage(e.target.value as 'en'|'es');setConfirmed(false);setResult(null);setError(null);}}><option value="en">{tr('English','Inglés')}</option><option value="es">{tr('Spanish','Español')}</option></select></label>
      {existing && <p className="text-ivory-400 text-sm">{tr('Existing test:','Prueba existente:')} {label(existing.status)}. {tr('No duplicate will be sent.','No se enviará un duplicado.')}</p>}
      <label className="flex items-start gap-3 text-ivory-300 text-sm"><input type="checkbox" className="mt-1" disabled={!canTest || !!existing} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{draft?.channel==='email' ? tr('Send one test to my confirmed owner email only.','Enviar una prueba solo a mi correo confirmado de propietario.') : tr('Send one generic test to this registered iPhone only.','Enviar una prueba genérica solo a este iPhone registrado.')}</label>
      <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={!canTest || !confirmed || !!existing} onClick={()=>void perform('send')}>{busy ? tr('Working…','Procesando…') : tr('Send owner-only test','Enviar prueba solo al propietario')}</button>
      {result && <p role="status" className="text-ivory-300 text-sm">{label(result.status)}. {result.duplicate ? tr('Duplicate prevented.','Duplicado evitado.') : tr('Provider acceptance is not proof of receipt.','La aceptación del proveedor no garantiza la recepción.')}</p>}
      {error && <p role="alert" className="text-red-400 text-xs">{error==='device' ? tr('Use an iPhone with system alerts enabled.','Usa un iPhone con alertas del sistema habilitadas.') : tr('Test not confirmed. Check consent, MFA, saved draft and history. Do not resend an uncertain attempt.','Prueba sin confirmar. Revisa el consentimiento, MFA, el borrador y el historial. No repitas un intento incierto.')}</p>}
      <p className="text-ivory-400 text-xs">{tr('If a prior attempt is reserved, in progress or unknown, do not create a new revision, switch language or use another email test mode to retry. Refresh history and investigate the original attempt.','Si un intento anterior está reservado, en curso o tiene resultado desconocido, no crees otra revisión, cambies el idioma ni uses otro modo de prueba de correo para reintentar. Actualiza el historial e investiga el intento original.')}</p>
      <button type="button" className="btn-secondary w-full" disabled={busy||loading} onClick={()=>{setConfirmed(false);setResult(null);setError(null);setLoading(true);setReload(n=>n+1);}}>{tr('Refresh external test history','Actualizar historial de pruebas externas')}</button>
      <p className="ui-label">{tr('External test history','Historial de pruebas externas')}</p>
      {!history.length && <p className="text-ivory-500 text-sm">{tr('No external tests yet.','Aún no hay pruebas externas.')}</p>}
      {history.map(item=><article key={item.id} className="rounded-xl bg-ink-900 p-3"><p className="text-ivory-100 text-sm">{item.channel==='email'?tr('Email','Correo'):tr('Push','Push')} · {item.language.toUpperCase()} · {label(item.status)}</p><p className="text-ivory-500 text-xs mt-1">{tr('Revision','Revisión')} {item.draft_revision} · {new Date(item.created_at).toLocaleString(language==='es'?'es':'en')}</p></article>)}
    </>}
  </section>;
}
