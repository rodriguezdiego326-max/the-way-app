import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type Draft = { id: string; revision: number; channel: string };
type Candidate = { plan_id: string; revision: number; eligible: boolean; recipient_count: number; language: 'en'|'es'|null; title: string; body: string };
type Receipt = { id: string; title: string; language: 'en'|'es'; status: 'unread'|'read'|'withdrawn'|'consent_revoked'; published_at: string };
type Status = { enabled: boolean; bulk_enabled: false; candidate: Candidate|null; history: Receipt[] };

export default function AdminInAppPilotPanel({draft,blocked}:{draft:Draft|null;blocked:boolean}) {
  const {language}=useLanguage();
  const tr=(en:string,es:string)=>language==='es'?es:en;
  const [state,setState]=useState<Status|null>(null);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [failed,setFailed]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [withdrawId,setWithdrawId]=useState<string|null>(null);
  const [notice,setNotice]=useState<'published'|'withdrawn'|null>(null);
  const [reload,setReload]=useState(0);
  const lock=useRef(false);
  const draftId=draft?.id??null;
  const revision=draft?.revision??null;
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        const {data,error}=await supabase.rpc('communication_in_app_pilot_status',{p_draft_id:draftId,p_revision:revision});
        if(error||!data||typeof data.enabled!=='boolean'||data.bulk_enabled!==false||!Array.isArray(data.history))throw new Error('status unavailable');
        if(active){setState(data as Status);setFailed(false);}
      }catch{if(active){setState(null);setFailed(true);}}
      finally{if(active)setLoading(false);}
    }
    void load();
    return()=>{active=false;};
  },[draftId,revision,reload]);
  function refresh(){setConfirmed(false);setWithdrawId(null);setState(null);setLoading(true);setReload(n=>n+1);}
  async function perform(kind:'toggle'|'publish'|'withdraw',id?:string){
    if(lock.current||busy||loading||failed||!state)return;
    const candidate=state.candidate;
    if(kind==='publish'&&(!state.enabled||blocked||draft?.channel!=='in_app'||!confirmed||!candidate?.eligible||candidate.recipient_count!==1||!candidate.language))return;
    if(kind==='withdraw'&&(!id||withdrawId!==id))return;
    lock.current=true;setBusy(true);setNotice(null);setConfirmed(false);
    try{
      if(kind==='toggle'){
        const {data,error}=await supabase.rpc('communication_in_app_pilot_set_enabled',{p_enabled:!state.enabled});
        if(error||data!==!state.enabled)throw new Error('toggle failed');
      }else if(kind==='publish'&&candidate){
        const {data,error}=await supabase.rpc('communication_in_app_pilot_publish',{p_plan_id:candidate.plan_id,p_language:candidate.language,p_expected_count:1,p_confirm:true});
        if(error||data?.scope!=='owner_only'||data.recipient_count!==1||data.bulk_enabled!==false||data.status!=='published')throw new Error('publication unconfirmed');
        setNotice('published');
      }else if(kind==='withdraw'&&id){
        const {data,error}=await supabase.rpc('communication_in_app_pilot_withdraw',{p_receipt_id:id,p_confirm:true});
        if(error||data!==true)throw new Error('withdrawal unconfirmed');
        setNotice('withdrawn');
      }
      refresh();
    }catch{setState(null);setFailed(true);setWithdrawId(null);}
    finally{lock.current=false;setBusy(false);}
  }
  const candidate=state?.candidate;
  const disabled=busy||loading||failed;
  const ready=Boolean(state?.enabled&&!blocked&&draft?.channel==='in_app'&&candidate?.eligible&&candidate.recipient_count===1&&candidate.language);
  function statusLabel(s:Receipt['status']){
    if(s==='withdrawn')return tr('Withdrawn','Retirado');
    if(s==='consent_revoked')return tr('Consent revoked','Consentimiento revocado');
    return s==='read'?tr('Read','Leído'):tr('Unread','No leído');
  }
  return <section className="premium-card p-4 space-y-3">
    <h3 className="font-serif text-lg text-ivory-100">{tr('In-app announcement pilot','Prueba de anuncios en la aplicación')}</h3>
    <p className="text-ivory-400 text-sm">{tr('Owner-only publication to the real Announcements inbox. Bulk delivery, email and push are not available here.','Publicación solo para el propietario en el buzón real de Anuncios. El envío masivo, el correo y las notificaciones push no están disponibles aquí.')}</p>
    {loading&&<p role="status" className="text-ivory-400 text-sm">{tr('Loading pilot status…','Cargando estado de prueba…')}</p>}
    {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Action could not be confirmed. Refresh status before retrying.','No se pudo confirmar la acción. Actualiza el estado antes de reintentar.')}</p>}
    <button type="button" disabled={busy||loading} className="btn-secondary w-full" onClick={refresh}>{tr('Refresh pilot status','Actualizar estado de prueba')}</button>
    {state&&<><p className="text-ivory-300 text-sm">{state.enabled?tr('Owner-only publication enabled','Publicación solo para el propietario habilitada'):tr('In-app pilot paused','Prueba en la aplicación pausada')}</p>
      <button type="button" className="btn-secondary w-full" disabled={disabled} onClick={()=>void perform('toggle')}>{state.enabled?tr('Pause in-app pilot','Pausar prueba en la aplicación'):tr('Enable owner-only pilot','Habilitar prueba solo para el propietario')}</button>
      {(!candidate||blocked||draft?.channel!=='in_app')?<p className="text-ivory-500 text-xs">{tr('Select a saved in-app draft, prepare its campaign plan above, then refresh pilot status.','Selecciona un borrador guardado para la aplicación, prepara su plan arriba y actualiza el estado de prueba.')}</p>:
      <div className="rounded-xl bg-ink-900 p-3 space-y-2 break-words">
        <p className="text-ivory-300 text-xs">{tr('Confirmed owner recipient','Destinatario propietario confirmado')}: {candidate.recipient_count}</p>
        <p className="text-ivory-100 font-medium">{candidate.title}</p><p className="text-ivory-300 text-sm whitespace-pre-wrap">{candidate.body}</p>
        <p className="text-ivory-500 text-xs">{tr('Language at publication','Idioma al publicar')}: {candidate.language==='es'?'Español':candidate.language==='en'?'English':'—'}</p>
        {!candidate.eligible&&<p className="text-ivory-400 text-xs">{tr('Not eligible: check consent, current language, audience changes or previous publication. A new saved revision and plan may be required.','No elegible: verifica el consentimiento, idioma actual, cambios de audiencia o publicación previa. Puede ser necesaria una nueva revisión y un plan.')}</p>}
        <label className="flex gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={confirmed} disabled={!ready||disabled} onChange={e=>setConfirmed(e.target.checked)}/>{tr('Publish one test announcement to my own account only.','Publicar un anuncio de prueba solo en mi propia cuenta.')}</label>
        <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={!ready||disabled||!confirmed} onClick={()=>void perform('publish')}>{tr('Publish owner-only announcement','Publicar anuncio solo para el propietario')}</button>
      </div>}
      {notice&&<p role="status" className="text-ivory-300 text-sm">{notice==='published'?tr('Published to your Announcements inbox only.','Publicado solo en tu buzón de Anuncios.'):tr('Announcement withdrawn.','Anuncio retirado.')}</p>}
      <p className="ui-label">{tr('Pilot publication history','Historial de publicaciones de prueba')}</p>
      {!state.history.length&&<p className="text-ivory-500 text-xs">{tr('No pilot publications yet.','Aún no hay publicaciones de prueba.')}</p>}
      {state.history.map(r=><article key={r.id} className="rounded-xl bg-ink-900 p-3 space-y-2 break-words"><p className="text-ivory-100 text-sm font-medium">{r.title}</p><p className="text-ivory-300 text-xs">{r.language.toUpperCase()} · {statusLabel(r.status)}</p>
        {r.status!=='withdrawn'&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>setWithdrawId(withdrawId===r.id?null:r.id)}>{tr('Withdraw announcement','Retirar anuncio')}</button>}
        {withdrawId===r.id&&<button type="button" disabled={disabled} className="btn-secondary w-full" onClick={()=>void perform('withdraw',r.id)}>{tr('Confirm withdrawal','Confirmar retiro')}</button>}
      </article>)}
    </>}
  </section>;
}
