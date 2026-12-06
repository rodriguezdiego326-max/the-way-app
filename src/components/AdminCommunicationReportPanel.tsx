import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

const metrics = {
 active_drafts: ['Active drafts','Borradores activos'],
 current_plans: ['Current plans','Planes vigentes'],
 publications_30d: ['In-app publications','Publicaciones en la aplicación'],
 withdrawals_30d: ['Withdrawals','Retiros'],
 rehearsals_30d: ['Push rehearsals (no send)','Simulaciones push (sin envío)'],
 audit_events_30d: ['Recorded audit events','Eventos de auditoría registrados'],
 owner_unresolved: ['Your unresolved tests','Tus pruebas sin resolver'],
 owner_reviews_30d: ['Your investigation reviews','Tus revisiones de investigación'],
} as const;
const dispositions = {
 investigating: ['Investigation underway','Investigación en curso'],
 acceptance_evidence: ['Provider acceptance evidence observed','Evidencia de aceptación del proveedor observada'],
 no_send_evidence: ['Evidence of no send observed','Evidencia de no envío observada'],
 inconclusive: ['Evidence inconclusive','Evidencia no concluyente'],
} as const;
const statuses = { reserved:['Reserved','Reservado'], attempting:['Attempt in progress','Intento en curso'], unknown:['Unknown','Desconocido'] } as const;
type Disposition = keyof typeof dispositions;
type Status = keyof typeof statuses;
type Report = Record<keyof typeof metrics,number> & { as_of:string; paused:boolean; window_days:30; window_from:string; eligible_accounts:Record<'completed'|'in_app'|'email'|'push',number>; retention_review_days:365; automatic_purge_enabled:false; audit_review_due:number; reconciliation_review_due:number };
type Review = { disposition:Disposition; observed_status:Status; recorded_at:string };
type Attempt = { source_kind:'external'|'branded'; source_id:string; draft_id:string; channel:'email'|'push'; created_at:string; status:Status; revision:number; language:'en'|'es'; latest_review:Review|null };
type ReviewHistory = Review & {id:string;source_id:string;source_kind:'external'|'branded';draft_id:string;channel:'email'|'push'};
type Queue = {total:number;attempts:Attempt[];recent_reviews:ReviewHistory[]};
const obj = (v:unknown):v is Record<string,unknown> => typeof v==='object' && v!==null && !Array.isArray(v);
const count = (v:unknown):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0;
const date = (v:unknown):v is string => typeof v==='string' && Number.isFinite(Date.parse(v));
const uuid = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const key = (o:object,v:unknown):v is string => typeof v==='string' && Object.prototype.hasOwnProperty.call(o,v);
const isReview=(v:unknown):v is Review=>obj(v)&&key(dispositions,v.disposition)&&key(statuses,v.observed_status)&&date(v.recorded_at);
const identity=(v:Record<string,unknown>)=>uuid(v.source_id)&&uuid(v.draft_id)&&['external','branded'].includes(String(v.source_kind))&&['email','push'].includes(String(v.channel))&&(v.source_kind!=='branded'||v.channel==='email');
function reportValid(v:unknown):v is Report {
 return obj(v)&&v.scope==='app_owner'&&v.production_email_enabled===false&&v.production_push_enabled===false&&typeof v.paused==='boolean'&&v.window_days===30&&date(v.as_of)&&date(v.window_from)&&Object.keys(metrics).every(k=>count(v[k]))&&obj(v.eligible_accounts)&&['completed','in_app','email','push'].every(k=>count((v.eligible_accounts as Record<string,unknown>)[k]))&&v.retention_review_days===365&&v.automatic_purge_enabled===false&&count(v.audit_review_due)&&count(v.reconciliation_review_due);
}
function queueValid(v:unknown):v is Queue {
 return obj(v)&&v.scope==='app_owner'&&v.production_delivery_enabled===false&&count(v.total)&&Array.isArray(v.attempts)&&v.attempts.length<=50&&v.total>=v.attempts.length&&v.attempts.every(x=>obj(x)&&identity(x)&&date(x.created_at)&&key(statuses,x.status)&&count(x.revision)&&x.revision>0&&['en','es'].includes(String(x.language))&&(x.latest_review===null||isReview(x.latest_review)))&&Array.isArray(v.recent_reviews)&&v.recent_reviews.length<=20&&v.recent_reviews.every(x=>obj(x)&&identity(x)&&typeof x.id==='string'&&/^[1-9][0-9]{0,18}$/.test(x.id)&&isReview(x));
}
const labels = (x:readonly [string,string],es:boolean)=>x[es?1:0];

export default function AdminCommunicationReportPanel(){
 const {language}=useLanguage(), es=language==='es';
 const tr=(en:string,sp:string)=>es?sp:en;
 const [open,setOpen]=useState(false);
 const [report,setReport]=useState<Report|null>(null);
 const [queue,setQueue]=useState<Queue|null>(null);
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 const [selected,setSelected]=useState<Attempt|null>(null);
 const [disposition,setDisposition]=useState<Disposition>('investigating');
 const [confirm,setConfirm]=useState(false);
 const [notice,setNotice]=useState(false);
 const lock=useRef(false), seq=useRef(0);
 useEffect(()=>()=>{seq.current+=1;lock.current=false;},[]);
 const resetSelection=()=>{setSelected(null);setConfirm(false);setDisposition('investigating');};
 const read=useCallback(async()=>{
  const [r,q]=await Promise.all([supabase.rpc('communication_admin_report'),supabase.rpc('communication_reconciliation_queue')]);
  if(r.error||q.error||!reportValid(r.data)||!queueValid(q.data))throw new Error('unavailable');
  return {report:r.data,queue:q.data};
 },[]);
 async function run(action:'read'|'review'){
  if(lock.current||(action==='review'&&(!selected||!confirm)))return;
  const ticket=++seq.current;lock.current=true;setBusy(true);setFailed(false);setNotice(false);
  try{
   if(action==='review'&&selected){
    const {data,error}=await supabase.rpc('communication_reconciliation_record',{p_source_kind:selected.source_kind,p_source_id:selected.source_id,p_expected_status:selected.status,p_disposition:disposition,p_confirm:true});
    if(error||!obj(data)||data.guard_retained!==true||data.production_delivery_enabled!==false||typeof data.created!=='boolean'||typeof data.id!=='string')throw new Error('unconfirmed');
   }
   const next=await read();if(ticket!==seq.current)return;
   setReport(next.report);setQueue(next.queue);resetSelection();setNotice(action==='review');
  }catch{if(ticket===seq.current){setReport(null);setQueue(null);resetSelection();setFailed(true);}}
  finally{if(ticket===seq.current){lock.current=false;setBusy(false);}}
 }
 return <section className="premium-card p-4 space-y-4">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Administrative reporting','Informes administrativos')}</h3>
  <p className="text-ivory-400 text-sm">{tr('Read-only activity totals and private investigation reviews. No campaign can be sent or unlocked here.','Totales de actividad de solo lectura y revisiones privadas de investigación. Aquí no se puede enviar ni desbloquear ninguna campaña.')}</p>
  <button type="button" disabled={busy} aria-expanded={open} className="btn-secondary w-full" onClick={()=>{if(open){setOpen(false);setReport(null);setQueue(null);setFailed(false);setNotice(false);resetSelection();}else{setOpen(true);void run('read');}}}>{open?tr('Hide reporting','Ocultar informes'):tr('Open reporting','Abrir informes')}</button>
  {open&&<>
   <button type="button" disabled={busy} className="btn-secondary w-full" onClick={()=>void run('read')}>{busy?tr('Working…','Procesando…'):tr('Refresh reports','Actualizar informes')}</button>
   {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Report or review not confirmed. Refresh before further action. Missing data is not zero.','Informe o revisión sin confirmar. Actualiza antes de continuar. Los datos ausentes no equivalen a cero.')}</p>}
   {notice&&<p role="status" className="text-ivory-200 text-sm">{tr('Investigation review recorded. No delivery lock was released.','Revisión de investigación registrada. No se liberó ningún bloqueo de envío.')}</p>}
   {report&&queue&&!busy&&<>
    <p className="text-ivory-400 text-xs">{tr('Snapshot (UTC)','Instantánea (UTC)')}: {new Date(report.as_of).toISOString()}</p>
    <p className="text-ivory-200 text-sm">{report.paused?tr('Campaigns paused at snapshot','Campañas pausadas en la instantánea'):tr('Campaign controls available at snapshot; separate authorization required','Controles de campaña disponibles en la instantánea; se requiere autorización separada')}</p>
    <p className="text-ivory-400 text-xs">{tr('Production email and push remain locked.','El correo y push de producción siguen bloqueados.')}</p>
    <div className="grid grid-cols-2 gap-2">
     {Object.entries(metrics).map(([k,label])=><div key={k} className="rounded-xl bg-ink-900 p-3"><p className="text-ivory-100 text-xl">{report[k as keyof typeof metrics]}</p><p className="text-ivory-400 text-xs">{labels(label,es)}{k.endsWith('_30d')?' · '+tr('30 days','30 días'):''}</p></div>)}
    </div>
    <h4 className="font-serif text-ivory-100">{tr('Current eligibility estimates','Estimaciones actuales de elegibilidad')}</h4>
    <div className="rounded-xl bg-ink-900 p-3 text-sm text-ivory-300 space-y-1">
     <p>{tr('Completed profiles','Perfiles completados')}: {report.eligible_accounts.completed}</p><p>{tr('In-app opted in','Consentimiento en la aplicación')}: {report.eligible_accounts.in_app}</p><p>{tr('Email eligible','Elegibles para correo')}: {report.eligible_accounts.email}</p><p>{tr('iPhone push eligible','Elegibles para push en iPhone')}: {report.eligible_accounts.push}</p>
     <p className="text-ivory-500 text-xs">{tr('Not a final audience review or a delivery count.','No es una revisión final de audiencia ni un recuento de entregas.')}</p>
    </div>
    <h4 className="font-serif text-ivory-100">{tr('Retention review','Revisión de retención')}</h4>
    <p className="text-ivory-400 text-sm">{tr('Proposed review threshold: 365 days. Automatic deletion is disabled. Records remain intact until a separate approved policy is implemented.','Umbral de revisión propuesto: 365 días. La eliminación automática está desactivada. Los registros se conservan hasta implementar una política aprobada por separado.')}</p>
    <p className="text-ivory-300 text-sm">{tr('Audit events older than threshold','Eventos de auditoría anteriores al umbral')}: {report.audit_review_due} · {tr('Investigation reviews','Revisiones de investigación')}: {report.reconciliation_review_due}</p>
    <h4 className="font-serif text-ivory-100">{tr('Unresolved owner-test investigation','Investigación de pruebas del propietario sin resolver')}</h4>
    <p className="text-ivory-400 text-xs">{tr('Only your own unresolved tests are shown. Evidence classifications are your observations, not verified provider results. Never retry an uncertain attempt. All locks stay in place.','Solo se muestran tus pruebas sin resolver. Las clasificaciones son tus observaciones, no resultados verificados del proveedor. Nunca reintentes un intento incierto. Todos los bloqueos se mantienen.')}</p>
    <p className="text-ivory-300 text-sm">{tr('Showing','Mostrando')} {queue.attempts.length} / {queue.total}</p>
    {queue.attempts.length===0&&<p className="text-ivory-400 text-sm">{tr('No unresolved owner tests.','No hay pruebas del propietario sin resolver.')}</p>}
    {queue.attempts.map(a=><article key={a.source_kind+':'+a.source_id} className="rounded-xl bg-ink-900 p-3 space-y-2 break-words">
     <p className="text-ivory-100 text-sm">{a.channel==='email'?tr('Email','Correo'):tr('Push','Push')} · {a.source_kind==='branded'?tr('Branded test','Prueba con marca'):tr('External test','Prueba externa')} · {labels(statuses[a.status],es)}</p>
     <p className="text-ivory-400 text-xs">{tr('Revision','Revisión')} {a.revision} · {a.language.toUpperCase()} · {new Date(a.created_at).toISOString()}</p>
     <p className="text-ivory-500 text-xs">{tr('Attempt ID','ID del intento')}: {a.source_id}</p>
     {a.latest_review&&<p className="text-ivory-300 text-xs">{tr('Last recorded review','Última revisión registrada')}: {labels(dispositions[a.latest_review.disposition],es)}</p>}
     <button type="button" className="btn-secondary w-full" onClick={()=>{setSelected(a);setConfirm(false);setDisposition('investigating');}}>{tr('Record investigation review','Registrar revisión de investigación')}</button>
    </article>)}
    {selected&&<div className="rounded-xl border border-ink-700 p-3 space-y-3">
     <p className="text-ivory-300 text-xs break-words">{tr('Reviewing attempt','Revisando intento')}: {selected.source_id}</p>
     <label className="block text-ivory-300 text-sm">{tr('Observed evidence','Evidencia observada')}<select className="w-full mt-1 rounded-xl bg-ink-900 border border-ink-700 p-2 text-ivory-100" value={disposition} onChange={e=>{setDisposition(e.target.value as Disposition);setConfirm(false);}}>{Object.entries(dispositions).map(([k,l])=><option key={k} value={k}>{labels(l,es)}</option>)}</select></label>
     <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{tr('I confirm recording this observation only. No delivery will be retried or unlocked.','Confirmo registrar solo esta observación. No se reintentará ni desbloqueará ningún envío.')}</label>
     <button type="button" disabled={!confirm} className="btn-primary w-full disabled:opacity-50" onClick={()=>void run('review')}>{tr('Record review','Registrar revisión')}</button>
     <button type="button" className="btn-secondary w-full" onClick={resetSelection}>{tr('Cancel','Cancelar')}</button>
    </div>}
    <h4 className="font-serif text-ivory-100">{tr('Recent investigation reviews (latest 20)','Revisiones de investigación recientes (últimas 20)')}</h4>
    {queue.recent_reviews.map(r=><div key={r.id} className="rounded-xl bg-ink-900 p-3 space-y-1 break-words"><p className="text-ivory-200 text-sm">{labels(dispositions[r.disposition],es)}</p><p className="text-ivory-400 text-xs">{labels(statuses[r.observed_status],es)} · {new Date(r.recorded_at).toISOString()}</p><p className="text-ivory-500 text-xs">{tr('Attempt ID','ID del intento')}: {r.source_id}</p></div>)}
   </>}
  </>}
 </section>;
}
