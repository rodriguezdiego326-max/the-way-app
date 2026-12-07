import { useEffect,useRef,useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { encoderGatewayRequest,gatewayOrigin,type GatewayStatus } from '@/lib/customEncoderGateway';

export default function CustomEncoderKeyPanel({churchId}:{churchId:string}){
 const {language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
 const [status,setStatus]=useState<GatewayStatus|null>(null);
 const [key,setKey]=useState('');
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState<'status'|'register'|null>(null);
 const [validation,setValidation]=useState(false);
 const [failed,setFailed]=useState<string|null>(null);
 const generation=useRef(0);
 const locked=useRef(false);
 const enabled=!!gatewayOrigin();
 const formatOk=/^[A-Za-z0-9_-]{24,128}$/.test(key);
 const lengthOk=key.length>=24&&key.length<=128;
 const charactersOk=/^[A-Za-z0-9_-]*$/.test(key);
 const validationText=!lengthOk?tr('Enter 24–128 characters.','Ingresa entre 24 y 128 caracteres.'):!charactersOk?tr('Remove spaces and unsupported characters. Only letters, numbers, hyphens and underscores are accepted.','Elimina espacios y caracteres no permitidos. Solo se aceptan letras, números, guiones y guiones bajos.'):!confirm?tr('Confirm that you are authorized to use this dedicated key.','Confirma que tienes autorización para usar esta clave dedicada.'):null;
 useEffect(()=>()=>{generation.current++;},[]);
 async function request(action:'status'|'register'){
  if(!enabled||locked.current)return;
  if(action==='register'){
   setValidation(true);
   if(status?.state!=='staged'||!confirm||!formatOk)return;
  }
  setValidation(false);
  const gen=++generation.current;
  locked.current=true;setBusy(action);setFailed(null);
  if(action==='status')setStatus(null);
  try{
   const result=await encoderGatewayRequest(churchId,action,action==='register'?key:undefined);
   if(gen===generation.current){
    if(action==='register'&&result.state!=='registered'){
     setFailed('gateway_not_registered');
    }
    setStatus(result);
   }
  }catch(error){
   if(gen===generation.current){setFailed(error instanceof Error ? error.message : 'gateway_unknown');setStatus(null);}
  }finally{
   locked.current=false;
   if(gen===generation.current){setBusy(null);setKey('');setConfirm(false);}
  }
 }
 const failureText=failed===null?null:({
  sign_in_required:tr('Your session is unavailable. Sign in again. (AUTH)','Tu sesión no está disponible. Inicia sesión de nuevo. (AUTH)'),
  gateway_auth:tr('The gateway rejected your session. Sign in again. (401)','La puerta de enlace rechazó tu sesión. Inicia sesión de nuevo. (401)'),
  gateway_forbidden:tr('The gateway could not verify church leadership and enabled RTMP. (403)','La puerta de enlace no pudo verificar el liderazgo y RTMP habilitado. (403)'),
  gateway_conflict:tr('Registration already exists or is not staged. Refresh status. (409)','El registro ya existe o no está preparado. Actualiza el estado. (409)'),
  gateway_invalid:tr('The gateway rejected the request or key format. Refresh status. (400)','La puerta de enlace rechazó la solicitud o el formato de la clave. Actualiza el estado. (400)'),
  gateway_native_transport:tr('iPhone HTTPS connection failed. Refresh status. (NATIVE)','Falló la conexión HTTPS del iPhone. Actualiza el estado. (NATIVE)'),
  gateway_web_transport:tr('Browser connection failed. Refresh status. (WEB)','Falló la conexión del navegador. Actualiza el estado. (WEB)'),
  gateway_response:tr('The gateway returned an unexpected response. Refresh status. (RESPONSE)','La puerta de enlace devolvió una respuesta inesperada. Actualiza el estado. (RESPONSE)'),
  gateway_http:tr('The gateway service is temporarily unavailable. Refresh status. (HTTP)','La puerta de enlace no está disponible temporalmente. Actualiza el estado. (HTTP)'),
  gateway_not_registered:tr('The gateway did not confirm registration. Check availability before retrying. (STATE)','La puerta de enlace no confirmó el registro. Verifica la disponibilidad antes de reintentar. (STATE)'),
  gateway_unavailable:tr('The test gateway configuration is unavailable. (CONFIG)','La configuración de prueba no está disponible. (CONFIG)')
 } as Record<string,string>)[failed]||tr('Could not confirm registration. Refresh status before retrying. (UNKNOWN)','No se pudo confirmar el registro. Actualiza el estado antes de reintentar. (UNKNOWN)');
 return <section className="rounded-xl border border-gold-500/20 p-4 mb-5 space-y-3">
  <h3 className="font-serif text-lg">{tr('Use your own encoder key','Usa tu propia clave de codificador')}</h3>
  <p className="text-xs text-ivory-400">{tr('Register a dedicated key controlled by your church. Your encoder must send to the SOLAPATH receiving address. Do not enter a private YouTube or Facebook key.','Registra una clave dedicada que controle tu iglesia. El codificador debe enviar a la dirección receptora de SOLAPATH. No ingreses claves privadas de YouTube ni Facebook.')}</p>
  {!enabled?<p className="text-xs text-ivory-400">{tr('Custom-key receiving is not deployed yet. Use the existing direct encoder connection below.','La recepción con clave propia aún no está desplegada. Usa la conexión directa existente abajo.')}</p>:<>
   <button type="button" className="btn-secondary w-full" disabled={busy!==null} onClick={()=>void request('status')}>{busy==='status'?tr('Checking availability…','Verificando disponibilidad…'):tr('Check custom-key availability','Verificar disponibilidad de clave propia')}</button>
   {status?.state==='not_staged'&&<p role="status" className="text-xs">{tr('This church needs gateway activation before registering a key.','Esta iglesia necesita activar la puerta de enlace antes de registrar una clave.')}</p>}
   {status?.state==='unavailable'&&<p role="status" className="text-xs">{tr('Registration is unavailable. Contact support.','El registro no está disponible. Contacta al soporte.')}</p>}
   {status?.state==='staged'&&<>
    <label className="text-xs">{tr('Church-owned encoder key','Clave de codificador de la iglesia')}<input aria-label={tr('Church-owned encoder key','Clave de codificador de la iglesia')} type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={128} disabled={busy!==null} value={key} onChange={e=>setKey(e.target.value)} aria-describedby="encoder-key-feedback" className="input-field w-full mt-2"/></label>
    <p className="text-xs text-ivory-400">{tr('24–128 characters: letters, numbers, hyphens or underscores. Use a strong dedicated key.','24–128 caracteres: letras, números, guiones o guiones bajos. Usa una clave dedicada y segura.')}</p>
    <div id="encoder-key-feedback" className="text-xs space-y-1" aria-live="polite">
     <p>{tr('Characters','Caracteres')}: {key.length}/128 — {lengthOk?tr('Length accepted','Longitud aceptada'):tr('Minimum 24 required','Mínimo de 24 requerido')}</p>
     {key.length>0&&!charactersOk&&<p className="text-clay-300">{tr('Unsupported characters detected.','Se detectaron caracteres no permitidos.')}</p>}
     {formatOk&&<p>{tr('Key format accepted.','Formato de clave aceptado.')}</p>}
    </div>
    <label className="flex gap-2 text-xs"><input type="checkbox" checked={confirm} disabled={busy!==null} onChange={e=>setConfirm(e.target.checked)}/>{tr('This is a dedicated key I am authorized to use for SOLAPATH.','Es una clave dedicada que tengo autorización para usar con SOLAPATH.')}</label>
    <button type="button" className="btn-primary w-full" disabled={busy!==null} onClick={()=>void request('register')}>{busy==='register'?tr('Registering key…','Registrando clave…'):tr('Register encoder key','Registrar clave del codificador')}</button>
    {validation&&validationText&&<p role="alert" className="text-clay-300 text-xs">{validationText}</p>}
    {busy==='register'&&<p role="status" aria-live="polite" className="text-xs">{tr('Submitting your key securely.','Enviando tu clave de forma segura.')}</p>}
   </>}
   {status?.state==='registered'&&<div className="space-y-2">
    <p role="status" className="text-gold-200 text-xs">{tr('Key registered. Incoming audio is not verified yet.','Clave registrada. El audio entrante aún no está verificado.')}</p>
    <label className="text-xs">{tr('Receiving server URL','URL del servidor receptor')}<input readOnly value={status.serverUrl||''} className="input-field w-full mt-1 text-xs"/></label>
    <p className="text-xs text-ivory-400">{tr('Use this URL and your own key in the encoder, then check direct audio status above. Keys are not displayed again. Contact support to change a key after stopping the encoder.','Usa esta URL y tu propia clave en el codificador. Luego verifica el estado del audio arriba. No se muestran las claves de nuevo. Contacta al soporte para cambiar una clave después de detener el codificador.')}</p>
   </div>}
   {failureText&&<p role="alert" className="text-clay-300 text-xs">{failureText}</p>}
  </>}
 </section>;
}
