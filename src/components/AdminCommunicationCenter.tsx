import { useEffect, useRef, useState } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';
import AdminCommunicationTestPanel from '@/components/AdminCommunicationTestPanel';
import AdminExternalTestPanel from '@/components/AdminExternalTestPanel';
import AdminCampaignPausePanel from '@/components/AdminCampaignPausePanel';
import AdminCommunicationReportPanel from '@/components/AdminCommunicationReportPanel';
import AdminCommunicationAuditPanel from '@/components/AdminCommunicationAuditPanel';
import AdminCampaignPlanningPanel from '@/components/AdminCampaignPlanningPanel';
import AdminInAppPilotPanel from '@/components/AdminInAppPilotPanel';
import AdminInAppPublicationPanel from '@/components/AdminInAppPublicationPanel';
import AdminEmailReadinessPanel from '@/components/AdminEmailReadinessPanel';
import AdminBrandedOwnerEmailPanel from '@/components/AdminBrandedOwnerEmailPanel';
import AdminPushReadinessPanel from '@/components/AdminPushReadinessPanel';
import AdminEmailPreviewPanel from '@/components/AdminEmailPreviewPanel';

type Channel = 'in_app' | 'email' | 'push';
type Audience = 'all' | 'en' | 'es';
type Draft = { id: string; revision: number; channel: Channel; audience: Audience; title_en: string; body_en: string; title_es: string; body_es: string; updated_at?: string };

function newDraft(): Draft {
  return { id: crypto.randomUUID(), revision: 0, channel: 'in_app', audience: 'all', title_en: '', body_en: '', title_es: '', body_es: '' };
}

export default function AdminCommunicationCenter() {
  const { language } = useLanguage();
  const es = language === 'es';
  const tr = (en: string, spanish: string) => es ? spanish : en;
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<{ audience: Audience; completed_profiles: number; in_app: number; email: number; push: number; delivery_enabled: false } | null>(null);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [campaignEpoch,setCampaignEpoch] = useState(0);
  const [showTestTools,setShowTestTools] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    async function loadDrafts() {
      try {
        const { data, error: rpcError } = await supabase.rpc('communication_draft_list');
        if (!active) return;
        if (rpcError || !Array.isArray(data)) { setLoadFailed(true); return; }
        setDrafts(data as Draft[]);
        setLoadFailed(false);
      } catch {
        if (active) setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDrafts();
    return () => { active = false; };
  }, [reload]);

  function edit(patch: Partial<Draft>) {
    if (lock.current) return;
    setDraft(previous => ({ ...previous, ...patch }));
    setDirty(true);
    setSaved(false);
    setPreview(null);
    setArchiveConfirm(false);
  }

  function select(next: Draft) {
    if (lock.current || dirty) return;
    setDraft(next);
    setSaved(false);
    setPreview(null);
    setError(false);
    setArchiveConfirm(false);
  }

  async function perform(kind: 'save' | 'preview' | 'archive') {
    if (lock.current || loading || loadFailed) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    setSaved(false);
    try {
      if (kind === 'preview') {
        const { data, error: rpcError } = await supabase.rpc('communication_eligibility_preview', { p_audience: draft.audience });
        if (rpcError || !data || data.delivery_enabled !== false || data.audience !== draft.audience || !['completed_profiles','in_app','email','push'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)) throw new Error('preview failed');
        setPreview(data);
      } else if (kind === 'save') {
        const { data, error: rpcError } = await supabase.rpc('communication_draft_save', {
          p_id: draft.id, p_revision: draft.revision, p_channel: draft.channel, p_audience: draft.audience,
          p_title_en: draft.title_en, p_body_en: draft.body_en, p_title_es: draft.title_es, p_body_es: draft.body_es,
        });
        if (rpcError || !data || data.id !== draft.id) throw new Error('save failed');
        const next = data as Draft;
        setDraft(next);
        setDrafts(previous => [next, ...previous.filter(item => item.id !== next.id)].slice(0, 50));
        setDirty(false);
        setSaved(true);
      } else {
        if (dirty || !archiveConfirm || !draft.revision) return;
        const { data, error: rpcError } = await supabase.rpc('communication_draft_archive', { p_id: draft.id, p_revision: draft.revision });
        if (rpcError || data !== true) throw new Error('archive failed');
        setDrafts(previous => previous.filter(item => item.id !== draft.id));
        setDraft(newDraft());
        setArchiveConfirm(false);
        setPreview(null);
        setDirty(false);
      }
    } catch { setError(true); }
    finally { lock.current = false; setBusy(false); }
  }

  const complete = [draft.title_en, draft.body_en, draft.title_es, draft.body_es].every(s => s.trim().length > 0);
  const disabled = loading || loadFailed || busy;

  return (
    <section className="space-y-4 pb-8">
      <div className="premium-card p-4">
        <div className="flex gap-3 items-center"><Mail size={20} className="text-gold-400" /><h2 className="font-serif text-xl text-ivory-50">{tr('Admin Communication Center', 'Centro de comunicaciones administrativas')}</h2></div>
        <p className="text-ivory-400 text-sm mt-3">{tr('In-app publication requires a fresh review and explicit confirmation. Production email and push delivery remain locked.', 'La publicación en la aplicación requiere una revisión reciente y confirmación explícita. El correo y push en producción siguen bloqueados.')}</p>
        <p className="text-ivory-500 text-xs mt-2">{tr('Do not include private user, prayer, or child information.', 'No incluyas información privada de usuarios, oraciones ni menores.')}</p>
      </div>
      <AdminCampaignPausePanel />
      <AdminCommunicationReportPanel />
      <AdminCommunicationAuditPanel />
      {loading && <p role="status" className="text-ivory-400 text-sm">{tr('Loading drafts…', 'Cargando borradores…')}</p>}
      {loadFailed && <div role="alert" className="premium-card p-4"><p className="text-red-400 text-sm">{tr('Could not load drafts. Verify access and try again.', 'No se pudieron cargar los borradores. Verifica el acceso e inténtalo de nuevo.')}</p><button className="btn-secondary w-full mt-2" onClick={() => { setLoading(true); setReload(n => n + 1); }}>{tr('Retry', 'Reintentar')}</button></div>}
      <div className="premium-card p-4 space-y-3">
        <p className="ui-label">{tr('Recent drafts', 'Borradores recientes')}</p>
        {!loading && !loadFailed && !drafts.length && <p className="text-ivory-500 text-sm">{tr('No saved drafts yet.', 'Aún no hay borradores guardados.')}</p>}
        {drafts.map(item => <button type="button" key={item.id} disabled={disabled || dirty} aria-pressed={draft.id === item.id} className="btn-secondary w-full text-left break-words disabled:opacity-50" onClick={() => select(item)}>{es ? item.title_es : item.title_en}</button>)}
        <button type="button" className="btn-secondary w-full disabled:opacity-50" disabled={disabled || dirty} onClick={() => select(newDraft())}>{tr('New draft', 'Nuevo borrador')}</button>
        {dirty && <button type="button" className="btn-ghost w-full" disabled={busy} onClick={() => { setDraft(drafts.find(x => x.id === draft.id) ?? newDraft()); setDirty(false); setSaved(false); setError(false); setPreview(null); }}>{tr('Discard unsaved changes', 'Descartar cambios sin guardar')}</button>}
      </div>
      <div className="premium-card p-4 space-y-4">
        <label className="block text-ivory-200 text-sm">{tr('Planned channel', 'Canal previsto')}
          <select className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" disabled={disabled} value={draft.channel} onChange={e => edit({channel:e.target.value as Channel})}>
            <option value="in_app">{tr('In-app announcement', 'Anuncio en la aplicación')}</option><option value="email">{tr('Email', 'Correo electrónico')}</option><option value="push">{tr('Push notification', 'Notificación push')}</option>
          </select>
        </label>
        <label className="block text-ivory-200 text-sm">{tr('Audience', 'Audiencia')}
          <select className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" disabled={disabled} value={draft.audience} onChange={e => edit({audience:e.target.value as Audience})}>
            <option value="all">{tr('All completed profiles', 'Todos los perfiles completados')}</option><option value="en">{tr('English profiles', 'Perfiles en inglés')}</option><option value="es">{tr('Spanish profiles', 'Perfiles en español')}</option>
          </select>
        </label>
        <button type="button" disabled={disabled} onClick={() => void perform('preview')} className="btn-secondary w-full disabled:opacity-50">{tr('Preview audience count', 'Ver cantidad de perfiles')}</button>
        {preview && <div role="status" className="rounded-xl bg-ink-900 p-3 text-ivory-300 text-sm space-y-1">
          <p>{tr('Completed profiles', 'Perfiles completados')}: {preview.completed_profiles}</p>
          <p>{tr('In-app opted in', 'Consentimiento en la aplicación')}: {preview.in_app}</p>
          <p>{tr('Email eligible', 'Elegibles para correo')}: {preview.email}</p>
          <p>{tr('iPhone push eligible', 'Elegibles para push en iPhone')}: {preview.push}</p>
          <p className="text-ivory-500 text-xs">{tr('Current eligibility estimates, not guaranteed deliveries. Review the final audience before publishing.', 'Estimaciones de elegibilidad actuales, no entregas garantizadas. Revisa la audiencia final antes de publicar.')}</p>
        </div>}
        {(['en','es'] as const).map(lang => {
          const titleKey = lang === 'en' ? 'title_en' : 'title_es';
          const bodyKey = lang === 'en' ? 'body_en' : 'body_es';
          return <div key={lang} className="space-y-3 border-t border-ink-700 pt-4">
            <p className="ui-label">{lang === 'en' ? tr('English message', 'Mensaje en inglés') : tr('Spanish message', 'Mensaje en español')}</p>
            <label className="block text-ivory-200 text-sm">{tr('Title / subject', 'Título / asunto')}
              <input disabled={disabled} value={draft[titleKey]} maxLength={120} onChange={e => edit({[titleKey]:e.target.value})} className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" />
            </label>
            <label className="block text-ivory-200 text-sm">{tr('Message', 'Mensaje')}
              <textarea disabled={disabled} value={draft[bodyKey]} maxLength={2000} rows={5} onChange={e => edit({[bodyKey]:e.target.value})} className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" />
            </label>
            <div className="rounded-xl bg-ink-900 p-3 break-words"><p className="text-ivory-500 text-xs">{tr('Text preview', 'Vista previa del texto')}</p><p className="text-ivory-100 font-medium mt-2">{draft[titleKey]}</p><p className="text-ivory-300 whitespace-pre-wrap text-sm mt-1">{draft[bodyKey]}</p></div>
          </div>;
        })}
        <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={disabled || !complete || !dirty} onClick={() => void perform('save')}>{busy ? tr('Working…', 'Procesando…') : tr('Save draft', 'Guardar borrador')}</button>
        {saved && <p role="status" className="text-ivory-300 text-sm">{tr('Draft saved. Nothing was sent.', 'Borrador guardado. No se envió nada.')}</p>}
        {error && <p role="alert" className="text-red-400 text-sm">{tr('Action could not be confirmed. Close and reopen the center to refresh saved drafts before retrying.', 'No se pudo confirmar la acción. Cierra y vuelve a abrir el centro para actualizar los borradores antes de reintentar.')}</p>}
        {!!draft.revision && !dirty && <button className="btn-secondary w-full" disabled={disabled} onClick={() => setArchiveConfirm(v => !v)}>{tr('Archive draft', 'Archivar borrador')}</button>}
        {archiveConfirm && <div className="space-y-2"><p className="text-ivory-400 text-sm">{tr('Archive this draft? It will no longer appear in the recent drafts list.', '¿Archivar este borrador? Ya no aparecerá en la lista de borradores recientes.')}</p><button disabled={disabled} className="btn-secondary w-full" onClick={() => void perform('archive')}>{tr('Confirm archive', 'Confirmar archivo')}</button></div>}
      </div>
      <AdminCampaignPlanningPanel key={'campaign:' + draft.id + ':' + draft.revision + ':' + dirty} draft={draft.revision > 0 && !dirty ? draft : null} blocked={disabled || dirty} onPlanChange={() => setCampaignEpoch(n=>n+1)} />
      <AdminInAppPublicationPanel key={'publication:' + draft.id + ':' + draft.revision + ':' + dirty + ':' + campaignEpoch} draft={draft.revision > 0 && !dirty ? draft : null} blocked={disabled || dirty} />
      <AdminPushReadinessPanel key={'push-readiness:'+draft.id+':'+draft.revision+':'+dirty+':'+campaignEpoch} draft={draft.revision>0&&!dirty?draft:null} blocked={disabled||dirty} />
      <AdminEmailPreviewPanel key={'email-preview:'+draft.id+':'+draft.revision+':'+dirty} draft={draft.revision>0&&!dirty?draft:null} />
      <AdminEmailReadinessPanel />
      <AdminBrandedOwnerEmailPanel key={'branded-owner:'+draft.id+':'+draft.revision+':'+dirty} draft={draft.revision>0&&!dirty?draft:null} blocked={disabled||dirty} />
      <section className="premium-card p-4 space-y-3">
        <h3 className="font-serif text-lg text-ivory-100">{tr('Owner-only test tools (not production)', 'Herramientas de prueba del propietario (no producción)')}</h3>
        <p className="text-ivory-400 text-sm">{tr('Use these tools only for private testing. An in-app pilot publication consumes its campaign revision and cannot be reused for production. For real announcements, use Controlled in-app publication above.', 'Usa estas herramientas solo para pruebas privadas. Una publicación de prueba consume la revisión de campaña y no se puede reutilizar en producción. Para anuncios reales, usa Publicación controlada en la aplicación arriba.')}</p>
        <button type="button" aria-expanded={showTestTools} className="btn-secondary w-full" onClick={()=>setShowTestTools(v=>!v)}>{showTestTools?tr('Hide owner-only test tools','Ocultar herramientas de prueba del propietario'):tr('Show owner-only test tools','Mostrar herramientas de prueba del propietario')}</button>
      </section>
      <div hidden={!showTestTools} className="space-y-4">
      <AdminInAppPilotPanel key={'pilot:' + draft.id + ':' + draft.revision + ':' + dirty + ':' + campaignEpoch} draft={draft.revision > 0 && !dirty ? draft : null} blocked={disabled || dirty} />
      <AdminCommunicationTestPanel key={draft.id + ':' + draft.revision + ':' + dirty} draft={draft.revision > 0 && !dirty ? draft : null} blocked={disabled || dirty} />
      <AdminExternalTestPanel key={'external:' + draft.id + ':' + draft.revision + ':' + dirty} draft={draft.revision > 0 && !dirty ? draft : null} blocked={disabled || dirty} />
      </div>
      <div className="flex items-start gap-2 text-ivory-500 text-xs"><ShieldCheck size={16} className="shrink-0 text-gold-400" /><span>{tr('Owner MFA is required. In-app publication is separately controlled. Email and push provider acceptance does not prove receipt.', 'Se requiere MFA del propietario. La publicación en la aplicación tiene controles separados. La aceptación del proveedor de correo o push no garantiza la recepción.')}</span></div>
    </section>
  );
}
