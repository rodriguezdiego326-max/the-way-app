import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type Draft = { id: string; revision: number; channel: 'in_app' | 'email' | 'push'; audience: 'all' | 'en' | 'es' };
type Preview = { preview_id: string; draft_id: string; revision: number; channel: Draft['channel']; audience: Draft['audience']; en: number; es: number; total: number; expires_at: string; delivery_enabled: false };
type Plan = { id: string; draft_id: string; revision: number; channel: Draft['channel']; audience: Draft['audience']; title_en: string; title_es: string; en: number; es: number; total: number; status: 'prepared' | 'superseded' | 'cancelled'; created_at: string; delivery_enabled: false };
const countsValid = (v: Preview | Plan) => [v.en,v.es,v.total].every(n=>Number.isSafeInteger(n)&&n>=0) && v.total===v.en+v.es;

export default function AdminCampaignPlanningPanel({ draft, blocked, onPlanChange }: { draft: Draft | null; blocked: boolean; onPlanChange?: () => void }) {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language==='es'?es:en;
  const [history,setHistory] = useState<Plan[]>([]);
  const [historyChannel,setHistoryChannel] = useState<'all'|Plan['channel']>('all');
  const [historyStatus,setHistoryStatus] = useState<'all'|Plan['status']>('all');
  const [historyFrom,setHistoryFrom] = useState('');
  const [historyTo,setHistoryTo] = useState('');
  const [preview,setPreview] = useState<Preview|null>(null);
  const [confirmed,setConfirmed] = useState(false);
  const [cancelId,setCancelId] = useState<string|null>(null);
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [failed,setFailed] = useState(false);
  const [notice,setNotice] = useState<'prepared'|'cancelled'|null>(null);
  const [reload,setReload] = useState(0);
  const lock=useRef(false);
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const {data,error}=await supabase.rpc('communication_campaign_history');
        if(error || !Array.isArray(data) || !data.every((v: Plan)=>v.delivery_enabled===false&&countsValid(v)&&['prepared','superseded','cancelled'].includes(v.status)&&['in_app','email','push'].includes(v.channel)&&typeof v.created_at==='string'&&Number.isFinite(Date.parse(v.created_at)))) throw new Error('history unavailable');
        if(active){setHistory(data as Plan[]);setFailed(false);}
      } catch {if(active)setFailed(true);}
      finally {if(active)setLoading(false);}
    }
    void load();
    return ()=>{active=false;};
  },[reload]);
  const existing=Boolean(draft&&history.some(p=>p.draft_id===draft.id&&p.revision===draft.revision));
  const disabled=busy||loading||failed;
  const invalidDateRange=Boolean(historyFrom&&historyTo&&historyFrom>historyTo);
  const filteredHistory=invalidDateRange?[]:history.filter(plan=>{
    const day=new Date(plan.created_at).toISOString().slice(0,10);
    return (historyChannel==='all'||plan.channel===historyChannel)
      &&(historyStatus==='all'||plan.status===historyStatus)
      &&(!historyFrom||day>=historyFrom)&&(!historyTo||day<=historyTo);
  });
  const channel=(c: Draft['channel'])=>c==='email'?tr('Email','Correo electrónico'):c==='push'?tr('iPhone push','Push en iPhone'):tr('In-app','En la aplicación');
  const audience=(a: Draft['audience'])=>a==='en'?tr('English profiles','Perfiles en inglés'):a==='es'?tr('Spanish profiles','Perfiles en español'):tr('All completed profiles','Todos los perfiles completados');
  async function perform(kind:'preview'|'prepare'|'cancel',id?:string){
    if(lock.current||disabled)return;
    if(kind!=='cancel'&&(!draft||blocked||existing))return;
    if(kind==='prepare'&&(!preview||!confirmed||preview.total===0||Date.parse(preview.expires_at)<=Date.now())) {setPreview(null);setConfirmed(false);return;}
    if(kind==='cancel'&&(!id||id!==cancelId))return;
    lock.current=true;setBusy(true);setConfirmed(false);setNotice(null);
    try{
      if(kind==='preview'&&draft){
        setPreview(null);
        const {data,error}=await supabase.rpc('communication_campaign_preview',{p_draft_id:draft.id,p_revision:draft.revision});
        if(error||!data||data.delivery_enabled!==false||data.draft_id!==draft.id||data.revision!==draft.revision||data.channel!==draft.channel||data.audience!==draft.audience||typeof data.preview_id!=='string'||!countsValid(data)||!Number.isFinite(Date.parse(data.expires_at)))throw new Error('preview unavailable');
        setPreview(data as Preview);
      }else if(kind==='prepare'&&draft&&preview){
        const {data,error}=await supabase.rpc('communication_campaign_prepare',{p_draft_id:draft.id,p_revision:draft.revision,p_preview_id:preview.preview_id,p_confirm:true});
        if(error||data?.status!=='prepared'||data.delivery_enabled!==false||data.total!==preview.total)throw new Error('prepare unavailable');
        setPreview(null);setNotice('prepared');setLoading(true);setReload(n=>n+1);onPlanChange?.();
      }else if(kind==='cancel'&&id){
        const {data,error}=await supabase.rpc('communication_campaign_cancel',{p_plan_id:id,p_confirm:true});
        if(error||data?.status!=='cancelled'||data.delivery_enabled!==false||data.id!==id)throw new Error('cancel unavailable');
        setCancelId(null);setNotice('cancelled');setPreview(null);setLoading(true);setReload(n=>n+1);onPlanChange?.();
      }
    }catch{setPreview(null);setCancelId(null);setFailed(true);}
    finally{lock.current=false;setBusy(false);}
  }
  return <section className="premium-card p-4 space-y-3">
    <h3 className="font-serif text-lg text-ivory-100">{tr('Campaign planning','Planificación de campañas')}</h3>
    <p className="text-ivory-400 text-sm">{tr('Prepare a plan for a saved bilingual draft. Planning does not authorize, schedule, publish or send messages. Publication requires a separate confirmation.','Prepara un plan para un borrador bilingüe guardado. La planificación no autoriza, programa, publica ni envía mensajes. Publicar requiere una confirmación separada.')}</p>
    {(!draft||blocked)&&<p className="text-ivory-500 text-xs">{tr('Select and save a complete draft first.','Primero selecciona y guarda un borrador completo.')}</p>}
    {existing&&<p className="text-ivory-400 text-sm">{tr('This revision already has a plan. Save a new revision to prepare another.','Esta revisión ya tiene un plan. Guarda una nueva revisión para preparar otro.')}</p>}
    <button type="button" className="btn-secondary w-full disabled:opacity-50" disabled={disabled||blocked||!draft||existing} onClick={()=>void perform('preview')}>{tr('Review eligible audience','Revisar audiencia elegible')}</button>
    {preview&&<div className="rounded-xl bg-ink-900 p-3 space-y-2 text-ivory-300 text-sm">
      <p>{channel(preview.channel)} · {audience(preview.audience)}</p>
      <p>{tr('English accounts','Cuentas en inglés')}: {preview.en}</p>
      <p>{tr('Spanish accounts','Cuentas en español')}: {preview.es}</p>
      <p className="text-ivory-100 font-medium">{tr('Eligible accounts','Cuentas elegibles')}: {preview.total}</p>
      <p className="text-ivory-500 text-xs">{tr('Counts are accounts, not devices or guaranteed deliveries. Preview expires in five minutes; eligibility is checked again when preparing.','Las cifras son cuentas, no dispositivos ni entregas garantizadas. La vista previa vence en cinco minutos; se verifica de nuevo la elegibilidad al preparar.')}</p>
      {preview.total===0?<p>{tr('No eligible accounts. Nothing can be prepared.','No hay cuentas elegibles. No se puede preparar un plan.')}</p>:<label className="flex items-start gap-2"><input type="checkbox" disabled={disabled||blocked} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{tr('I confirm this draft and audience for planning only. No messages will be sent.','Confirmo este borrador y audiencia solo para planificación. No se enviarán mensajes.')}</label>}
      <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={disabled||blocked||!confirmed||preview.total===0} onClick={()=>void perform('prepare')}>{tr('Prepare campaign plan','Preparar plan de campaña')}</button>
    </div>}
    {notice&&<p role="status" className="text-ivory-300 text-sm">{notice==='prepared'?tr('Plan prepared. Nothing was sent.','Plan preparado. No se envió nada.'):tr('Plan cancelled. Any associated in-app announcement is withdrawn.','Plan cancelado. Se retiró cualquier anuncio en la aplicación asociado.')}</p>}
    {failed&&<div role="alert"><p className="text-red-400 text-sm">{tr('Could not confirm this action. Refresh history and review a new audience preview before retrying.','No se pudo confirmar esta acción. Actualiza el historial y revisa una nueva vista previa antes de reintentar.')}</p><button type="button" className="btn-secondary w-full mt-2" onClick={()=>{setFailed(false);setLoading(true);setReload(n=>n+1);}}>{tr('Refresh history','Actualizar historial')}</button></div>}
    <p className="ui-label">{tr('Campaign plan history','Historial de planes de campaña')}</p>
    <p className="text-ivory-500 text-xs">{tr('Filters apply to the latest 50 plans returned for your App Owner account, not a complete audit log. Dates use UTC.','Los filtros se aplican a los últimos 50 planes devueltos para tu cuenta de propietario de la aplicación, no a un registro de auditoría completo. Las fechas usan UTC.')}</p>
    <div className="grid grid-cols-1 gap-3">
      <label className="text-ivory-300 text-sm">{tr('Channel','Canal')}
        <select className="w-full mt-1 rounded-xl border border-ink-700 bg-ink-900 p-2 text-ivory-100" value={historyChannel} disabled={busy} onChange={e=>{setHistoryChannel(e.target.value as typeof historyChannel);setCancelId(null);}}>
          <option value="all">{tr('All channels','Todos los canales')}</option>
          {(['in_app','email','push'] as const).map(c=><option key={c} value={c}>{channel(c)}</option>)}
        </select>
      </label>
      <label className="text-ivory-300 text-sm">{tr('Status','Estado')}
        <select className="w-full mt-1 rounded-xl border border-ink-700 bg-ink-900 p-2 text-ivory-100" value={historyStatus} disabled={busy} onChange={e=>{setHistoryStatus(e.target.value as typeof historyStatus);setCancelId(null);}}>
          <option value="all">{tr('All statuses','Todos los estados')}</option>
          <option value="prepared">{tr('Prepared','Preparado')}</option>
          <option value="superseded">{tr('Superseded','Reemplazado')}</option>
          <option value="cancelled">{tr('Cancelled','Cancelado')}</option>
        </select>
      </label>
      <label className="text-ivory-300 text-sm">{tr('From date (UTC)','Desde (UTC)')}
        <input type="date" className="w-full mt-1 rounded-xl border border-ink-700 bg-ink-900 p-2 text-ivory-100" value={historyFrom} disabled={busy} onChange={e=>{setHistoryFrom(e.target.value);setCancelId(null);}}/>
      </label>
      <label className="text-ivory-300 text-sm">{tr('Through date (UTC)','Hasta (UTC)')}
        <input type="date" className="w-full mt-1 rounded-xl border border-ink-700 bg-ink-900 p-2 text-ivory-100" value={historyTo} disabled={busy} onChange={e=>{setHistoryTo(e.target.value);setCancelId(null);}}/>
      </label>
      <button type="button" disabled={busy} className="btn-secondary w-full" onClick={()=>{setHistoryChannel('all');setHistoryStatus('all');setHistoryFrom('');setHistoryTo('');setCancelId(null);}}>{tr('Clear filters','Borrar filtros')}</button>
    </div>
    {invalidDateRange&&<p role="alert" className="text-red-400 text-sm">{tr('The start date must not be after the end date.','La fecha inicial no puede ser posterior a la fecha final.')}</p>}
    {loading&&<p className="text-ivory-500 text-xs">{tr('Loading…','Cargando…')}</p>}
    {!loading&&!failed&&!invalidDateRange&&<p role="status" className="text-ivory-400 text-xs">{tr('Matching plans','Planes coincidentes')}: {filteredHistory.length} / {history.length}</p>}
    {!loading&&!failed&&!invalidDateRange&&history.length>0&&filteredHistory.length===0&&<p className="text-ivory-500 text-xs">{tr('No plans match these filters.','Ningún plan coincide con estos filtros.')}</p>}
    {!loading&&!history.length&&<p className="text-ivory-500 text-xs">{tr('No campaign plans yet.','Aún no hay planes de campaña.')}</p>}
    {!loading&&!failed&&filteredHistory.map(plan=><article key={plan.id} className="rounded-xl bg-ink-900 p-3 space-y-2 break-words">
      <p className="text-ivory-100 text-sm font-medium">{language==='es'?plan.title_es:plan.title_en}</p>
      <p className="text-ivory-300 text-xs">{channel(plan.channel)} · {audience(plan.audience)} · {tr('Revision','Revisión')} {plan.revision}</p>
      <p className="text-ivory-400 text-xs">{tr('Created (UTC)','Creado (UTC)')}: {new Date(plan.created_at).toISOString().slice(0,16).replace('T',' ')}</p>
      <p className="text-ivory-300 text-xs">{tr('Accounts at preparation','Cuentas al preparar')}: {plan.total} · {plan.status==='cancelled'?tr('Cancelled','Cancelado'):plan.status==='superseded'?tr('Superseded','Reemplazado'):tr('Prepared — no publication authorization','Preparado — sin autorización de publicación')}</p>
      {plan.status!=='cancelled'&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>setCancelId(cancelId===plan.id?null:plan.id)}>{tr('Cancel plan','Cancelar plan')}</button>}
      {cancelId===plan.id&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>void perform('cancel',plan.id)}>{tr('Confirm cancellation','Confirmar cancelación')}</button>}
    </article>)}
  </section>;
}
