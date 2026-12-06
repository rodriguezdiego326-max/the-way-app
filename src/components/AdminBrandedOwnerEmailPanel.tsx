import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useLanguage} from '@/lib/i18n';
type Draft={id:string;revision:number;channel:string};
type History={id:string;draft_id:string;revision:number;language:'en'|'es';status:string;created_at:string;unsubscribed:boolean};
type Status={eligible:boolean;armed:boolean;bulk_enabled:false;configured:boolean;mailing_address:string|null;footer_hash:string|null;history:History[]};
function valid(v:unknown):v is Status{
 if(!v||typeof v!=='object')return false;
 const s=v as Record<string,unknown>;
 return typeof s.eligible==='boolean'&&typeof s.armed==='boolean'&&s.bulk_enabled===false&&typeof s.configured==='boolean'&&Array.isArray(s.history)&&(s.configured?typeof s.mailing_address==='string'&&typeof s.footer_hash==='string'&&/^[0-9a-f]{64}$/.test(s.footer_hash):s.mailing_address===null&&s.footer_hash===null);
}
export default function AdminBrandedOwnerEmailPanel({draft,blocked}:{draft:Draft|null;blocked:boolean}){
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [status,setStatus]=useState<Status|null>(null);
 const [lang,setLang]=useState<'en'|'es'>(language);
 const [footerConfirm,setFooterConfirm]=useState(false);
 const [sendConfirm,setSendConfirm]=useState(false);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 const [notice,setNotice]=useState<string|null>(null);
 const [reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const {data,error}=await supabase.functions.invoke('communication-branded-owner',{body:{action:'status'}});
    if(error||!valid(data))throw new Error('unconfirmed');
    if(active){setStatus(data);setFailed(false);}
   }catch{if(active){setStatus(null);setFailed(true);}}
   finally{if(active)setLoading(false);}
  }
  void load();return()=>{active=false;};
 },[reload]);
 const unavailable=loading||busy||failed||!status;
 const canArm=Boolean(!unavailable&&!blocked&&status?.configured&&status.eligible&&draft?.channel==='email'&&draft.revision>0);
 const existing=status?.history.find(h=>h.draft_id===draft?.id&&h.revision===draft?.revision&&h.language===lang);
 const canSend=canArm&&status?.armed===true&&!existing;
 function label(state:string){
  switch(state){
   case 'accepted':return tr('Provider accepted','Aceptado por el proveedor');
   case 'failed':return tr('Failed','Fallido');
   case 'blocked':return tr('Blocked before sending','Bloqueado antes del envío');
   case 'reserved':return tr('Reserved — not confirmed','Reservado — sin confirmar');
   case 'attempting':return tr('In progress — do not resend','En curso — no reenviar');
   default:return tr('Unknown — do not resend','Desconocido — no reenviar');
  }
 }
 async function perform(action:'arm'|'pause'|'send'){
  if(lock.current||busy||loading||!status)return;
  if(action==='arm'&&(!canArm||!footerConfirm||status.armed))return;
  if(action==='send'&&(!canSend||!sendConfirm||!draft))return;
  lock.current=true;setBusy(true);setFailed(false);setFooterConfirm(false);setSendConfirm(false);setNotice(null);
  try{
   const body=action==='pause'?{action}:action==='arm'?{action,confirm:true,footer_hash:status.footer_hash}:{action,confirm:true,footer_hash:status.footer_hash,draft_id:draft?.id,revision:draft?.revision,language:lang};
   const {data,error}=await supabase.functions.invoke('communication-branded-owner',{body});
   if(error)throw new Error('unconfirmed');
   if(action==='send'){
    if(data?.bulk_enabled!==false||typeof data.status!=='string')throw new Error('unconfirmed');
    setNotice(data.duplicate===true?'duplicate':data.status);
    const next=await supabase.functions.invoke('communication-branded-owner',{body:{action:'status'}});
    if(next.error||!valid(next.data))throw new Error('unconfirmed');
    setStatus(next.data);
   }else{
    if(!valid(data)||data.armed!==(action==='arm'))throw new Error('unconfirmed');
    setStatus(data);
   }
  }catch{setFailed(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="premium-card p-4 space-y-3">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Branded owner-only email pilot','Prueba de correo con marca solo para el propietario')}</h3>
  <p className="text-ivory-400 text-sm">{tr('One actual email to your confirmed, enrolled owner address only. No campaign audience is sent email. Production email remains locked.','Un correo real solo a tu dirección de propietario confirmada y suscrita. No se envía correo a la audiencia de la campaña. El correo en producción permanece bloqueado.')}</p>
  <button type="button" disabled={busy||loading} className="btn-secondary w-full" onClick={()=>{setFooterConfirm(false);setSendConfirm(false);setNotice(null);setLoading(true);setReload(n=>n+1);}}>{tr('Refresh branded email status','Actualizar estado de correo con marca')}</button>
  {loading&&<p role="status" className="text-ivory-400 text-sm">{tr('Loading pilot status…','Cargando estado de prueba…')}</p>}
  {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Action not confirmed. Refresh status and check history before any further attempt.','Acción no confirmada. Actualiza el estado y revisa el historial antes de otro intento.')}</p>}
  {status&&<>
   <p className="text-ivory-200 text-sm">{status.armed?tr('Pilot armed for one attempt (expires in five minutes)','Prueba habilitada para un intento (vence en cinco minutos)'):tr('Branded owner email pilot paused','Prueba de correo del propietario en pausa')}</p>
   <p className="text-ivory-400 text-xs">{status.eligible?tr('Owner enrollment confirmed','Suscripción del propietario confirmada'):tr('Owner email enrollment required','Se requiere suscripción de correo del propietario')}</p>
   {!status.configured?<p role="status" className="text-ivory-400 text-sm">{tr('Sending blocked: approved postal address or mail configuration required.','Envío bloqueado: se requiere dirección postal aprobada o configuración de correo.')}</p>:<div className="rounded-xl bg-ink-900 p-3 text-ivory-200 text-sm break-words"><p className="text-ivory-500 text-xs">{tr('Sender postal address in the message footer','Dirección postal del remitente al pie del mensaje')}</p><p>{status.mailing_address}</p></div>}
   {!status.armed&&<>
    <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={footerConfirm} disabled={!canArm} onChange={e=>setFooterConfirm(e.target.checked)}/>{tr('I confirm the displayed postal address is valid and authorized for this email footer.','Confirmo que la dirección postal mostrada es válida y está autorizada para el pie de este correo.')}</label>
    <button type="button" disabled={!canArm||!footerConfirm} className="btn-secondary w-full disabled:opacity-50" onClick={()=>void perform('arm')}>{tr('Arm one owner email test','Habilitar una prueba de correo del propietario')}</button>
   </>}
   <button type="button" disabled={busy||loading} className="btn-secondary w-full" onClick={()=>void perform('pause')}>{tr('Pause branded email pilot','Pausar prueba de correo con marca')}</button>
   <label className="block text-ivory-200 text-sm">{tr('Test language','Idioma de prueba')}<select className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100" value={lang} disabled={busy||loading} onChange={e=>{setLang(e.target.value as 'en'|'es');setSendConfirm(false);setNotice(null);}}><option value="en">{tr('English','Inglés')}</option><option value="es">{tr('Spanish','Español')}</option></select></label>
   {existing&&<p className="text-ivory-400 text-sm">{tr('Existing attempt:','Intento existente:')} {label(existing.status)}. {tr('No duplicate will be sent.','No se enviará un duplicado.')}</p>}
   <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={sendConfirm} disabled={!canSend} onChange={e=>setSendConfirm(e.target.checked)}/>{tr('Send this saved email revision to my confirmed owner address only.','Enviar esta revisión guardada solo a mi dirección de propietario confirmada.')}</label>
   <button type="button" disabled={!canSend||!sendConfirm} className="btn-primary w-full disabled:opacity-50" onClick={()=>void perform('send')}>{tr('Send branded owner email test','Enviar prueba de correo con marca al propietario')}</button>
   <p className="text-ivory-500 text-xs">{tr('Maximum two attempts per hour; one per saved revision and language. Each claimed attempt automatically pauses the pilot. No automatic retries. Pausing cannot recall an already-started send.','Máximo dos intentos por hora; uno por revisión guardada e idioma. Cada intento autorizado pausa automáticamente la prueba. No hay reintentos automáticos. Pausar no retira un envío ya iniciado.')}</p>
   {notice&&<p role="status" className="text-ivory-300 text-sm">{notice==='duplicate'?tr('Duplicate prevented','Duplicado evitado'):label(notice)}. {tr('Provider acceptance is not proof of receipt.','La aceptación del proveedor no garantiza la recepción.')}</p>}
   <p className="text-ivory-400 text-xs">{tr('Do not use a new revision, another language or a plain email test to repeat an unresolved attempt. Refresh history and investigate the original attempt first.','No uses una revisión nueva, otro idioma ni una prueba de correo simple para repetir un intento sin resolver. Actualiza el historial e investiga primero el intento original.')}</p>
   <p className="ui-label">{tr('Branded owner email history','Historial de correos con marca del propietario')}</p>
   {!status.history.length&&<p className="text-ivory-500 text-xs">{tr('No attempts yet.','Aún no hay intentos.')}</p>}
   {status.history.map(h=><article key={h.id} className="rounded-xl bg-ink-900 p-3"><p className="text-ivory-100 text-sm">{h.language.toUpperCase()} · {label(h.status)}</p><p className="text-ivory-500 text-xs">{tr('Revision','Revisión')} {h.revision} · {new Date(h.created_at).toLocaleString(language==='es'?'es':'en')}</p>{h.unsubscribed&&<p className="text-ivory-300 text-xs">{tr('Unsubscribe link redeemed','Enlace de cancelación utilizado')}</p>}</article>)}
  </>}
 </section>;
}
