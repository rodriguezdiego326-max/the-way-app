import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type TestStatus={eligible:boolean;production_delivery_enabled:false;test_state:'none'|'issued'|'expired'|'redeemed'};
function valid(v:unknown):v is TestStatus{
 if(!v||typeof v!=='object')return false;
 const s=v as Record<string,unknown>;
 return typeof s.eligible==='boolean'&&s.production_delivery_enabled===false&&['none','issued','expired','redeemed'].includes(String(s.test_state));
}
export default function AdminEmailReadinessPanel(){
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [status,setStatus]=useState<TestStatus|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 const [confirmIssue,setConfirmIssue]=useState(false);
 const [confirmRedeem,setConfirmRedeem]=useState(false);
 const [token,setToken]=useState<{value:string;expiresAt:string}|null>(null);
 const [notice,setNotice]=useState<'issued'|'redeemed'|null>(null);
 const [reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const {data,error}=await supabase.rpc('communication_email_test_status');
    if(error||!valid(data))throw new Error('status unavailable');
    if(active){setStatus(data);setFailed(false);}
   }catch{if(active){setStatus(null);setFailed(true);}}
   finally{if(active)setLoading(false);}
  }
  void load();return()=>{active=false;};
 },[reload]);
 const disabled=busy||loading||failed||!status;
 async function perform(kind:'issue'|'redeem'){
  if(lock.current||disabled)return;
  if(kind==='issue'&&(!status?.eligible||!confirmIssue))return;
  if(kind==='redeem'&&(!token||!confirmRedeem||Date.parse(token.expiresAt)<=Date.now()))return;
  lock.current=true;setBusy(true);setConfirmIssue(false);setConfirmRedeem(false);setNotice(null);
  try{
   if(kind==='issue'){
    setToken(null);
    const {data,error}=await supabase.rpc('communication_email_test_token_issue',{p_confirm:true});
    if(error||data?.scope!=='owner_only'||data.email_sent!==false||typeof data.token!=='string'||!/^[0-9a-f]{64}$/.test(data.token)||!Number.isFinite(Date.parse(data.expires_at)))throw new Error('test unavailable');
    setToken({value:data.token,expiresAt:data.expires_at});setStatus(previous=>previous?{...previous,test_state:'issued'}:previous);setNotice('issued');
   }else if(token){
    // No authorization header, API key, cookies, account address or URL token.
    // This exercises the unauthenticated recipient capability, not an admin RPC.
    const url=String(import.meta.env.VITE_SUPABASE_URL).replace(/\/$/,'')+'/functions/v1/communication-email-unsubscribe-test';
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:token.value}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
    if(!response.ok)throw new Error('request unavailable');
    const result=await response.json();
    setToken(null);
    if(result?.ok!==true||result.status!=='request_processed')throw new Error('request unconfirmed');
    const {data,error}=await supabase.rpc('communication_email_test_status');
    if(error||!valid(data)||data.eligible||data.test_state!=='redeemed')throw new Error('revocation unconfirmed');
    setStatus(data);setNotice('redeemed');
   }
  }catch{setToken(null);setStatus(null);setFailed(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className="premium-card p-4 space-y-3">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Production email readiness','Preparación de correo en producción')}</h3>
  <p className="text-ivory-400 text-sm">{tr('Production email is locked. Prepare bilingual Email drafts and review eligible accounts in Campaign planning. Only confirmed, explicitly enrolled addresses qualify. No messages are sent here.','El correo en producción está bloqueado. Prepara borradores bilingües de correo y revisa las cuentas elegibles en Planificación de campañas. Solo califican las direcciones confirmadas con consentimiento explícito. Aquí no se envían mensajes.')}</p>
  {loading&&<p role="status" className="text-ivory-400 text-sm">{tr('Loading email readiness…','Cargando preparación de correo…')}</p>}
  {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Action unconfirmed. Refresh status before repeating any test.','Acción no confirmada. Actualiza el estado antes de repetir una prueba.')}</p>}
  <button type="button" disabled={busy||loading} className="btn-secondary w-full" onClick={()=>{setToken(null);setConfirmIssue(false);setConfirmRedeem(false);setNotice(null);setLoading(true);setFailed(false);setReload(n=>n+1);}}>{tr('Refresh email readiness','Actualizar preparación de correo')}</button>
  {status&&<>
   <p className="text-ivory-300 text-sm">{status.eligible?tr('Owner email enrollment confirmed','Suscripción de correo del propietario confirmada'):tr('Owner email enrollment not eligible','Suscripción de correo del propietario no elegible')}</p>
   <p className="text-ivory-500 text-xs">{tr('Manage enrollment in You → Notifications. Email test tokens expire in 15 minutes. The test actually turns off your optional email announcements; other channels are unchanged.','Administra la suscripción en Tú → Notificaciones. Los tokens de prueba vencen en 15 minutos. La prueba desactiva tus anuncios opcionales por correo; los demás canales no cambian.')}</p>
   {status.eligible&&!token&&<>
    <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={confirmIssue} disabled={disabled} onChange={e=>setConfirmIssue(e.target.checked)}/>{tr('Prepare an unsubscribe test for my own account only.','Preparar una prueba de cancelación solo para mi cuenta.')}</label>
    <button type="button" className="btn-secondary w-full disabled:opacity-50" disabled={disabled||!confirmIssue} onClick={()=>void perform('issue')}>{tr('Prepare unsubscribe test','Preparar prueba de cancelación')}</button>
   </>}
   {token&&<div className="rounded-xl bg-ink-900 p-3 space-y-3">
    <p className="text-ivory-300 text-sm">{tr('Test capability ready. No email was sent.','Prueba preparada. No se envió correo.')}</p>
    <label className="flex items-start gap-2 text-ivory-300 text-sm"><input type="checkbox" checked={confirmRedeem} disabled={disabled} onChange={e=>setConfirmRedeem(e.target.checked)}/>{tr('Revoke my email announcement consent through the public test endpoint.','Revocar mi consentimiento de anuncios por correo mediante el punto de prueba público.')}</label>
    <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={disabled||!confirmRedeem} onClick={()=>void perform('redeem')}>{tr('Run unsubscribe test','Ejecutar prueba de cancelación')}</button>
   </div>}
   {notice==='redeemed'&&<p role="status" className="text-ivory-300 text-sm">{tr('Unsubscribe verified. Your optional email announcements are off.','Cancelación verificada. Tus anuncios opcionales por correo están desactivados.')}</p>}
   <p className="text-ivory-500 text-xs">{tr('Last unsubscribe test','Última prueba de cancelación')}: {status.test_state==='redeemed'?tr('Redeemed','Utilizada'):status.test_state==='expired'?tr('Expired','Vencida'):status.test_state==='issued'?tr('Issued','Emitida'):tr('None','Ninguna')}</p>
  </>}
 </section>;
}
