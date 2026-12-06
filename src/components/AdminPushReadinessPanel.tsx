import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useLanguage} from '@/lib/i18n';

type Draft={id:string;revision:number;channel:string;audience:string};
type Counts={en_accounts:number;es_accounts:number;en_devices:number;es_devices:number};
type Review=Counts&{review_id:string;plan_id:string;draft_id:string;revision:number;audience:string;expires_at:string;message_en:string;message_es:string;delivery_enabled:false;max_accounts:25;max_devices:25};
type Rehearsal=Counts&{id:string;plan_id:string;draft_id:string;revision:number;checked_at:string;status:'rehearsed';sent:0};
type Status={delivery_enabled:false;max_accounts:25;max_devices:25;history:Rehearsal[]};
function validCounts(value:unknown):value is Counts{
 if(!value||typeof value!=='object')return false;
 const v=value as Counts;
 const n=[v.en_accounts,v.es_accounts,v.en_devices,v.es_devices];
 return n.every(x=>Number.isSafeInteger(x)&&x>=0)&&v.en_devices>=v.en_accounts&&v.es_devices>=v.es_accounts&&v.en_accounts+v.es_accounts>=1&&v.en_accounts+v.es_accounts<=25&&v.en_devices+v.es_devices<=25;
}
function validStatus(value:unknown):value is Status{
 if(!value||typeof value!=='object')return false;
 const s=value as Status;
 return s.delivery_enabled===false&&s.max_accounts===25&&s.max_devices===25&&Array.isArray(s.history)&&s.history.every(h=>validCounts(h)&&h.status==='rehearsed'&&h.sent===0&&typeof h.id==='string'&&Number.isFinite(Date.parse(h.checked_at)));
}
function validReview(value:unknown,draft:Draft):value is Review{
 if(!validCounts(value))return false;
 const v=value as Review;
 return v.delivery_enabled===false&&v.max_accounts===25&&v.max_devices===25&&typeof v.review_id==='string'&&typeof v.plan_id==='string'&&v.draft_id===draft.id&&v.revision===draft.revision&&v.audience===draft.audience&&Number.isFinite(Date.parse(v.expires_at))&&typeof v.message_en==='string'&&typeof v.message_es==='string';
}

export default function AdminPushReadinessPanel({draft,blocked}:{draft:Draft|null;blocked:boolean}){
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [status,setStatus]=useState<Status|null>(null);
 const [review,setReview]=useState<Review|null>(null);
 const [confirmed,setConfirmed]=useState(false);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState(false);
 const [reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const {data,error:rpcError}=await supabase.rpc('communication_push_review_status');
    if(rpcError||!validStatus(data))throw new Error('status');
    if(active){setStatus(data);setError(null);}
   }catch{if(active){setStatus(null);setError('status');}}
   finally{if(active)setLoading(false);}
  }
  void load();return()=>{active=false;};
 },[reload]);
 const canReview=!loading&&!busy&&!blocked&&!!status&&draft?.channel==='push'&&draft.revision>0;
 const fresh=!!review&&Date.parse(review.expires_at)>Date.now()&&review.draft_id===draft?.id&&review.revision===draft?.revision;
 function reason(code:string){
  switch(code){
   case 'current_push_plan_required':return tr('Prepare a current Push campaign plan first.','Prepara primero un plan de campaña push vigente.');
   case 'push_audience_changed_new_plan_required':return tr('The audience changed. Create a new draft revision and campaign plan.','La audiencia cambió. Crea una nueva revisión y un plan de campaña.');
   case 'push_audience_outside_initial_limit':return tr('The reviewed audience must contain 1–25 accounts and 1–25 registered iPhones.','La audiencia revisada debe contener entre 1 y 25 cuentas y entre 1 y 25 iPhones registrados.');
   case 'push_registrations_need_review':return tr('A registration is malformed or duplicated. No rehearsal can proceed.','Un registro no es válido o está duplicado. No se puede realizar el ensayo.');
   case 'fresh_push_review_required':return tr('The review expired or changed. Review the push audience again.','La revisión venció o cambió. Revisa nuevamente la audiencia push.');
   case 'push_audience_or_device_changed':return tr('Consent, language or device registration changed. Review the audience again.','Cambió el consentimiento, idioma o registro de dispositivo. Revisa nuevamente la audiencia.');
   default:return tr('Action not confirmed. Refresh status and review history before continuing.','Acción no confirmada. Actualiza el estado y revisa el historial antes de continuar.');
  }
 }
 function refresh(){
  setReview(null);setConfirmed(false);setNotice(false);setError(null);setLoading(true);setReload(n=>n+1);
 }
 async function perform(action:'review'|'rehearse'){
  if(lock.current||!canReview||!draft)return;
  if(action==='rehearse'&&(!review||!fresh||!confirmed))return;
  lock.current=true;setBusy(true);setConfirmed(false);setError(null);setNotice(false);
  try{
   if(action==='review'){
    setReview(null);
    const {data,error:rpcError}=await supabase.rpc('communication_push_review',{p_draft_id:draft.id,p_revision:draft.revision});
    if(rpcError)throw new Error(rpcError.message);
    if(!validReview(data,draft))throw new Error('status');
    setReview(data);
   }else if(review){
    const accounts=review.en_accounts+review.es_accounts,devices=review.en_devices+review.es_devices;
    const {data,error:rpcError}=await supabase.rpc('communication_push_rehearse',{p_review_id:review.review_id,p_expected_accounts:accounts,p_expected_devices:devices,p_confirm:true});
    if(rpcError)throw new Error(rpcError.message);
    if(data?.status!=='rehearsed'||data.sent!==0||data.delivery_enabled!==false||data.accounts!==accounts||data.devices!==devices)throw new Error('status');
    setReview(null);setNotice(true);
    const next=await supabase.rpc('communication_push_review_status');
    if(next.error||!validStatus(next.data))throw new Error('status');
    setStatus(next.data);
   }
  }catch(err){setReview(null);setError(err instanceof Error?err.message:'status');}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="premium-card p-4 space-y-3">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Push audience readiness','Preparación de audiencia push')}</h3>
  <p className="text-ivory-400 text-sm">{tr('Review the accounts and registered production iPhones eligible for a saved Push campaign. This is a no-send rehearsal. No notifications are sent, and production push remains locked.','Revisa las cuentas y los iPhones de producción registrados elegibles para una campaña push guardada. Este es un ensayo sin envío. No se envían notificaciones y el push en producción permanece bloqueado.')}</p>
  <p className="text-ivory-200 text-sm">{tr('Production push delivery locked','Envío push en producción bloqueado')}</p>
  <button type="button" disabled={loading||busy} className="btn-secondary w-full" onClick={refresh}>{tr('Refresh push readiness','Actualizar preparación push')}</button>
  {loading&&<p role="status" className="text-ivory-400 text-sm">{tr('Loading push readiness…','Cargando preparación push…')}</p>}
  {error&&<p role="alert" className="text-red-400 text-sm">{reason(error)}</p>}
  <p className="text-ivory-500 text-xs">{tr('Save a Push draft and prepare its campaign plan first. Initial limit: 25 accounts and 25 registered iPhones. No device tokens or recipient identities are displayed.','Guarda primero un borrador push y prepara su plan de campaña. Límite inicial: 25 cuentas y 25 iPhones registrados. No se muestran tokens de dispositivos ni identidades de destinatarios.')}</p>
  <button type="button" disabled={!canReview} className="btn-secondary w-full disabled:opacity-50" onClick={()=>void perform('review')}>{tr('Review push audience','Revisar audiencia push')}</button>
  {review&&<div className="rounded-xl bg-ink-900 p-3 space-y-3">
   <p className="text-ivory-100 font-medium">{tr('Push audience reviewed','Audiencia push revisada')}</p>
   <p className="text-ivory-300 text-sm">{tr('Eligible accounts','Cuentas elegibles')}: {review.en_accounts+review.es_accounts} · EN {review.en_accounts} · ES {review.es_accounts}</p>
   <p className="text-ivory-300 text-sm">{tr('Registered iPhones','iPhones registrados')}: {review.en_devices+review.es_devices} · EN {review.en_devices} · ES {review.es_devices}</p>
   <p className="text-ivory-500 text-xs">{tr('Generic lock-screen message (no private or draft content)','Mensaje genérico de pantalla bloqueada (sin contenido privado ni del borrador)')}</p>
   <p className="text-ivory-300 text-sm">EN: {review.message_en}</p><p className="text-ivory-300 text-sm">ES: {review.message_es}</p>
   <p className="text-ivory-500 text-xs">{tr('Review expires in five minutes. Changes to consent or device registration require a fresh review.','La revisión vence en cinco minutos. Los cambios de consentimiento o registro requieren una nueva revisión.')}</p>
   <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" disabled={!canReview||!fresh} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{tr('Confirm these account and iPhone counts for a no-send rehearsal only.','Confirmo estas cantidades de cuentas e iPhones solo para un ensayo sin envío.')}</label>
   <button type="button" disabled={!canReview||!fresh||!confirmed} className="btn-primary w-full disabled:opacity-50" onClick={()=>void perform('rehearse')}>{tr('Confirm no-send push rehearsal','Confirmar ensayo push sin envío')}</button>
  </div>}
  {notice&&<p role="status" className="text-ivory-200 text-sm">{tr('Push rehearsal verified. Notifications sent: 0.','Ensayo push verificado. Notificaciones enviadas: 0.')}</p>}
  {status&&<>
   <p className="ui-label">{tr('Push rehearsal history','Historial de ensayos push')}</p>
   {!status.history.length&&<p className="text-ivory-500 text-xs">{tr('No rehearsals yet.','Aún no hay ensayos.')}</p>}
   {status.history.map(h=><article key={h.id} className="rounded-xl bg-ink-900 p-3 space-y-1"><p className="text-ivory-100 text-sm">{tr('Verified — no send','Verificado — sin envío')}</p><p className="text-ivory-400 text-xs">{tr('Accounts','Cuentas')}: {h.en_accounts+h.es_accounts} · {tr('iPhones','iPhones')}: {h.en_devices+h.es_devices} · {tr('Sent','Enviadas')}: 0</p><p className="text-ivory-500 text-xs">{tr('Revision','Revisión')} {h.revision} · {new Date(h.checked_at).toLocaleString(language==='es'?'es':'en')}</p></article>)}
  </>}
 </section>;
}
