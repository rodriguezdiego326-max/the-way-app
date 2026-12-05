import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type Draft={id:string;revision:number;channel:string;audience:string};
type Review={preview_id:string;plan_id:string;draft_id:string;revision:number;audience:string;content:{title_en:string;body_en:string;title_es:string;body_es:string};en:number;es:number;total:number;expires_at:string;max_recipients:number};
type Publication={id:string;title_en:string;title_es:string;audience:string;en:number;es:number;total:number;status:'published'|'withdrawn';read:number;unread:number;revoked:number;retained:number;published_at:string};
type Status={armed:boolean;armed_preview:string|null;max_recipients:number;history:Publication[]};
const validCount=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const validReview=(v:Review)=>[v.en,v.es,v.total].every(validCount)&&v.total===v.en+v.es&&v.total>0&&v.total<=25&&v.max_recipients===25&&Number.isFinite(Date.parse(v.expires_at));

export default function AdminInAppPublicationPanel({draft,blocked}:{draft:Draft|null;blocked:boolean}){
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [status,setStatus]=useState<Status|null>(null);
 const [review,setReview]=useState<Review|null>(null);
 const [armConfirm,setArmConfirm]=useState(false);
 const [publishConfirm,setPublishConfirm]=useState(false);
 const [withdrawId,setWithdrawId]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [failed,setFailed]=useState(false);
 const [failureReason,setFailureReason]=useState<string|null>(null);
 const [notice,setNotice]=useState<'armed'|'paused'|'published'|'withdrawn'|null>(null);
 const [reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const {data,error}=await supabase.rpc('communication_in_app_publication_status');
    if(error||!data||typeof data.armed!=='boolean'||data.max_recipients!==25||!Array.isArray(data.history))throw new Error('status unavailable');
    if(active){setStatus(data as Status);setFailed(false);}
   }catch{if(active){setStatus(null);setFailed(true);}}
   finally{if(active)setLoading(false);}
  }
  void load();return()=>{active=false;};
 },[reload]);
 function reloadStatus(){setLoading(true);setStatus(null);setReload(n=>n+1);}
 function resetReview(){setReview(null);setArmConfirm(false);setPublishConfirm(false);}
 const disabled=busy||loading||failed||!status;
 const eligible=!!draft&&draft.channel==='in_app'&&!blocked;
 const reviewed=!!review&&eligible&&review.draft_id===draft?.id&&review.revision===draft?.revision&&Date.parse(review.expires_at)>Date.now();
 const armedForReview=!!status?.armed&&reviewed&&status.armed_preview===review?.preview_id;
 function audience(a:string){return a==='en'?tr('English profiles','Perfiles en inglés'):a==='es'?tr('Spanish profiles','Perfiles en español'):tr('All eligible profiles','Todos los perfiles elegibles');}
 async function perform(kind:'review'|'arm'|'publish'|'pause'|'withdraw',id?:string){
  if(lock.current||disabled)return;
  if(kind==='review'&&(!eligible||!draft||status?.armed))return;
  if(kind==='arm'&&(!review||!reviewed||!armConfirm||status?.armed))return;
  if(kind==='publish'&&(!review||!armedForReview||!publishConfirm))return;
  if(kind==='withdraw'&&(!id||id!==withdrawId))return;
  lock.current=true;setBusy(true);setNotice(null);setArmConfirm(false);setPublishConfirm(false);
  try{
   if(kind==='review'&&draft){
    resetReview();
    const {data,error}=await supabase.rpc('communication_in_app_publication_review',{p_draft_id:draft.id,p_revision:draft.revision});
    if(error)throw new Error(error.message);
    if(!data||!validReview(data)||data.draft_id!==draft.id||data.revision!==draft.revision||data.audience!==draft.audience||typeof data.preview_id!=='string'||!data.content||!['title_en','title_es','body_en','body_es'].every(k=>typeof data.content[k]==='string'))throw new Error('review failed');
    setReview(data as Review);
   }else if(kind==='arm'&&review){
    const {data,error}=await supabase.rpc('communication_in_app_publication_arm',{p_preview_id:review.preview_id,p_confirm:true});
    if(error||data!==true)throw new Error('arming failed');
    setNotice('armed');reloadStatus();
   }else if(kind==='publish'&&review){
    const {data,error}=await supabase.rpc('communication_in_app_publication_publish',{p_preview_id:review.preview_id,p_expected_en:review.en,p_expected_es:review.es,p_confirm:true});
    if(error||data?.status!=='published'||data.recipient_count!==review.total||data.auto_paused!==true)throw new Error('publication unconfirmed');
    resetReview();setNotice('published');reloadStatus();
   }else if(kind==='pause'){
    const {data,error}=await supabase.rpc('communication_in_app_publication_pause');
    if(error||data!==true)throw new Error('pause unconfirmed');
    resetReview();setNotice('paused');reloadStatus();
   }else if(kind==='withdraw'&&id){
    const {data,error}=await supabase.rpc('communication_in_app_publication_withdraw',{p_publication_id:id,p_confirm:true});
    if(error||data!==true)throw new Error('withdrawal unconfirmed');
    resetReview();setWithdrawId(null);setNotice('withdrawn');reloadStatus();
   }
  }catch(error){
   setFailureReason(error instanceof Error?error.message:null);
   resetReview();setWithdrawId(null);setStatus(null);setFailed(true);
  }
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="premium-card p-4 space-y-3">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Controlled in-app publication','Publicación controlada en la aplicación')}</h3>
  <p className="text-ivory-400 text-sm">{tr('This publishes real announcements to consenting eligible accounts, not just your account. Maximum 25 accounts per publication. Email and push distribution are not available here.','Esto publica anuncios reales para cuentas elegibles con consentimiento, no solo para tu cuenta. Máximo de 25 cuentas por publicación. No se distribuye correo ni push aquí.')}</p>
  {loading&&<p role="status" className="text-ivory-400 text-sm">{tr('Loading publication status…','Cargando estado de publicación…')}</p>}
  {failed&&<p role="alert" className="text-red-400 text-sm">{failureReason==='fresh_unpublished_plan_required'?tr('This campaign revision has already been used for a pilot or production publication. Save a new revision and prepare a new campaign plan.','Esta revisión ya se usó para una publicación de prueba o en producción. Guarda una nueva revisión y prepara un nuevo plan.'):failureReason==='current_in_app_plan_required'?tr('Prepare a campaign plan for this saved in-app draft before reviewing the final audience.','Prepara un plan de campaña para este borrador guardado antes de revisar la audiencia final.'):failureReason==='audience_changed_new_plan_required'?tr('The eligible audience changed. Save a new revision and prepare a new plan.','La audiencia elegible cambió. Guarda una nueva revisión y prepara un nuevo plan.'):tr('Action not confirmed. Refresh status and check history before retrying. A changed audience may require a new draft revision and plan.','Acción no confirmada. Actualiza el estado y revisa el historial antes de reintentar. Una audiencia distinta puede requerir una nueva revisión y un plan.')}</p>}
  <button type="button" disabled={busy||loading} className="btn-secondary w-full" onClick={()=>{resetReview();setFailed(false);setFailureReason(null);reloadStatus();}}>{tr('Refresh publication status','Actualizar estado de publicación')}</button>
  {status&&<>
   <p className="text-ivory-300 text-sm font-medium">{status.armed?tr('Armed for one publication','Preparado para una publicación'):tr('Production in-app publication paused','Publicación en producción pausada')}</p>
   {status.armed&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>void perform('pause')}>{tr('Pause production publication','Pausar publicación en producción')}</button>}
   {!eligible&&<p className="text-ivory-500 text-xs">{tr('Select a saved in-app draft and prepare its campaign plan first.','Primero selecciona un borrador guardado en la aplicación y prepara su plan de campaña.')}</p>}
   <button type="button" disabled={disabled||!eligible||status.armed} className="btn-secondary w-full disabled:opacity-50" onClick={()=>void perform('review')}>{tr('Review final publication audience','Revisar audiencia final de publicación')}</button>
   {review&&<div className="rounded-xl bg-ink-900 p-3 space-y-3 break-words">
    <p className="text-ivory-300 text-sm">{audience(review.audience)}</p>
    <p className="text-ivory-300 text-sm">{tr('English accounts','Cuentas en inglés')}: {review.en} · {tr('Spanish accounts','Cuentas en español')}: {review.es}</p>
    <p className="text-ivory-100 font-medium">{tr('Real recipients','Destinatarios reales')}: {review.total}</p>
    <p className="text-ivory-500 text-xs">{tr('Review and arming expire in five minutes. Audience and consent are rechecked before publication.','La revisión y preparación vencen en cinco minutos. La audiencia y el consentimiento se verifican antes de publicar.')}</p>
    <div className="border-t border-ink-700 pt-2"><p className="text-ivory-500 text-xs">English</p><p className="text-ivory-100 font-medium">{review.content.title_en}</p><p className="text-ivory-300 text-sm whitespace-pre-wrap">{review.content.body_en}</p></div>
    <div className="border-t border-ink-700 pt-2"><p className="text-ivory-500 text-xs">Español</p><p className="text-ivory-100 font-medium">{review.content.title_es}</p><p className="text-ivory-300 text-sm whitespace-pre-wrap">{review.content.body_es}</p></div>
    {!status.armed&&<>
     <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={armConfirm} disabled={disabled||!reviewed} onChange={e=>setArmConfirm(e.target.checked)}/>{tr('I reviewed this audience and content and want to arm one real publication.','He revisado esta audiencia y contenido y deseo preparar una publicación real.')}</label>
     <button type="button" disabled={disabled||!reviewed||!armConfirm} className="btn-secondary w-full disabled:opacity-50" onClick={()=>void perform('arm')}>{tr('Arm one publication','Preparar una publicación')}</button>
    </>}
    {armedForReview&&<>
     <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={publishConfirm} disabled={disabled} onChange={e=>setPublishConfirm(e.target.checked)}/>{tr('Publish now to the exact reviewed consenting audience.','Publicar ahora para la audiencia exacta revisada con consentimiento.')}</label>
     <button type="button" disabled={disabled||!publishConfirm} className="btn-primary w-full disabled:opacity-50" onClick={()=>void perform('publish')}>{tr('Publish real in-app announcement','Publicar anuncio real en la aplicación')}</button>
    </>}
   </div>}
   {notice&&<p role="status" className="text-ivory-300 text-sm">{notice==='published'?tr('Published to the reviewed audience. Publication automatically paused.','Publicado para la audiencia revisada. Publicación pausada automáticamente.'):notice==='armed'?tr('Armed. Nothing has been published yet.','Preparado. Aún no se ha publicado nada.'):notice==='paused'?tr('Production publication paused.','Publicación en producción pausada.'):tr('Announcement withdrawn.','Anuncio retirado.')}</p>}
   <p className="ui-label">{tr('Production publication history','Historial de publicaciones en producción')}</p>
   {!status.history.length&&<p className="text-ivory-500 text-xs">{tr('No production publications yet.','Aún no hay publicaciones en producción.')}</p>}
   {status.history.map(p=><article key={p.id} className="rounded-xl bg-ink-900 p-3 space-y-2 break-words">
    <p className="text-ivory-100 text-sm font-medium">{language==='es'?p.title_es:p.title_en}</p>
    <p className="text-ivory-300 text-xs">{audience(p.audience)} · {p.status==='withdrawn'?tr('Withdrawn','Retirado'):tr('Published','Publicado')}</p>
    <p className="text-ivory-300 text-xs">{tr('Published accounts','Cuentas publicadas')}: {p.total} · EN {p.en} · ES {p.es}</p>
    <p className="text-ivory-300 text-xs">{tr('Read (retained records)','Leídos (registros conservados)')}: {p.read} · {tr('Visible unread','No leídos visibles')}: {p.unread} · {tr('Consent revoked','Consentimiento revocado')}: {p.revoked}</p>
    {p.retained<p.total&&<p className="text-ivory-500 text-xs">{tr('Some recipient records are no longer retained.','Algunos registros de destinatarios ya no se conservan.')}</p>}
    {p.status!=='withdrawn'&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>setWithdrawId(withdrawId===p.id?null:p.id)}>{tr('Withdraw publication','Retirar publicación')}</button>}
    {withdrawId===p.id&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>void perform('withdraw',p.id)}>{tr('Confirm withdrawal for all recipients','Confirmar retiro para todos los destinatarios')}</button>}
   </article>)}
  </>}
 </section>;
}
