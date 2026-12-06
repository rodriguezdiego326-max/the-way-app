import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

const bands = {lt5:'0–4','5_9':'5–9','10_19':'10–19','20_49':'20–49','50_99':'50–99','100_249':'100–249','250_499':'250–499','500_999':'500–999','1000_plus':'1,000+'} as const;
type Band=keyof typeof bands;
const engagement={bible_accounts:['Accounts with reading records updated','Cuentas con registros de lectura actualizados'],walk_accounts:['Accounts with completed Walks','Cuentas con Caminatas completadas'],study_accounts:['Accounts with new study records','Cuentas con nuevos registros de estudio']} as const;
const community={church_accounts:['Accounts with church membership or visitor records','Cuentas con registros de miembro o visitante de iglesia'],represented_churches:['Churches represented in membership records','Iglesias representadas en registros de membresía'],group_accounts:['Accounts joined to church groups','Cuentas unidas a grupos de iglesia'],circle_accounts:['Accounts in private circles','Cuentas en círculos privados'],publishing_churches:['Churches with currently published studies from last 30 days','Iglesias con estudios publicados actualmente de los últimos 30 días']} as const;
const ops={welcome_outstanding:['Welcome email jobs outstanding','Tareas de correo de bienvenida pendientes'],welcome_accepted_30d:['Welcome jobs created in 30 days, provider accepted','Tareas de bienvenida creadas en 30 días, aceptadas por proveedor'],welcome_issues_30d:['Welcome jobs created in 30 days, failed or unknown','Tareas de bienvenida creadas en 30 días, fallidas o desconocidas'],reminder_outstanding:['Onboarding reminder jobs outstanding','Tareas de recordatorio de incorporación pendientes'],reminder_accepted_30d:['Reminder jobs created in 30 days, provider accepted','Recordatorios creados en 30 días, aceptados por proveedor'],reminder_issues_30d:['Reminder jobs created in 30 days, failed or unknown','Recordatorios creados en 30 días, fallidos o desconocidos']} as const;
type Insights={as_of:string;engagement:Record<keyof typeof engagement,Band>;community:Record<keyof typeof community,Band>;operations:Record<keyof typeof ops,Band>&{campaigns_paused:boolean;unresolved_test_guards:number}};
const obj=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const band=(v:unknown):v is Band=>typeof v==='string'&&Object.prototype.hasOwnProperty.call(bands,v);
const bandMap=(v:unknown,keys:object)=>obj(v)&&Object.keys(keys).every(k=>band(v[k]));
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function parse(v:unknown):Insights{
 if(!obj(v)||v.scope!=='app_owner'||v.schema_version!==1||v.window_days!==30||!stamp(v.as_of)||!stamp(v.window_from)||v.includes_admin_and_test_accounts!==true||v.new_telemetry_enabled!==false||v.measurement!=='record_metadata'||v.privacy!=='fixed_bands_v1'||!bandMap(v.engagement,engagement)||!bandMap(v.community,community)||!bandMap(v.operations,ops)||!obj(v.operations)||typeof v.operations.campaigns_paused!=='boolean'||v.operations.production_email_enabled!==false||v.operations.production_push_enabled!==false||typeof v.operations.unresolved_test_guards!=='number'||!Number.isSafeInteger(v.operations.unresolved_test_guards)||v.operations.unresolved_test_guards<0||v.operations.service_uptime_measured!==false||v.operations.provider_delivery_verified!==false)throw new Error('invalid insights');
 return v as unknown as Insights;
}
export default function AdminOwnerInsightsPanel(){
 const {language}=useLanguage(),es=language==='es';
 const tr=(en:string,sp:string)=>es?sp:en;
 const [value,setValue]=useState<Insights|null>(null),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false);
 const seq=useRef(0),lock=useRef(false);
 const load=useCallback(async()=>{
  if(lock.current)return;lock.current=true;const ticket=++seq.current;
  setBusy(true);setFailed(false);setValue(null);
  try{const {data,error}=await supabase.rpc('app_owner_insights');if(error)throw error;const next=parse(data);if(ticket===seq.current)setValue(next);}
  catch{if(ticket===seq.current)setFailed(true);}
  finally{if(ticket===seq.current){lock.current=false;setBusy(false);}}
 },[]);
 useEffect(()=>{void load();return()=>{seq.current+=1;lock.current=false;};},[load]);
 const cards=<K extends string,>(labels:Record<K,readonly [string,string]>,values:Record<K,Band>)=><div className="grid grid-cols-2 gap-2">{(Object.keys(labels) as K[]).map(k=><div key={k} className="rounded-xl bg-ink-900 p-3"><p className="font-serif text-xl text-ivory-100">{bands[values[k]]}</p><p className="text-ivory-400 text-xs">{labels[k][es?1:0]}</p></div>)}</div>;
 return <section className="premium-card p-4 space-y-4">
  <h2 className="font-serif text-xl text-ivory-100">{tr('Engagement, community and operations','Participación, comunidad y operaciones')}</h2>
  <p className="text-ivory-400 text-sm">{tr('Fixed aggregate ranges reduce exposure of individual behavior. No user, church, group or language drilldown. Includes retained administrative and test accounts.','Los rangos agregados fijos reducen la exposición del comportamiento individual. Sin desglose por usuario, iglesia, grupo o idioma. Incluye cuentas administrativas y de prueba conservadas.')}</p>
  <button type="button" disabled={busy} className="btn-secondary w-full" onClick={()=>void load()}>{busy?tr('Loading…','Cargando…'):tr('Refresh insights','Actualizar indicadores')}</button>
  {busy&&<p role="status" className="text-ivory-400 text-sm">{tr('Checking aggregate records…','Verificando registros agregados…')}</p>}
  {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Insights unavailable. Refresh or verify your owner session. Missing data is not zero.','Indicadores no disponibles. Actualiza o verifica tu sesión de propietario. Los datos ausentes no equivalen a cero.')}</p>}
  {value&&!busy&&<>
   <p className="text-ivory-500 text-xs">{tr('Snapshot (UTC)','Instantánea (UTC)')}: {new Date(value.as_of).toISOString()}</p>
   <h3 className="font-serif text-ivory-100">{tr('Discipleship feature engagement · last 30 days','Participación en funciones de discipulado · últimos 30 días')}</h3>
   {cards<keyof typeof engagement>(engagement,value.engagement)}
   <p className="text-ivory-500 text-xs">{tr('Counts reflect saved record activity, not all Bible reading, app time, spiritual maturity or the content of studies. Reading updates can include progress changes.','Los recuentos reflejan actividad de registros guardados, no toda la lectura bíblica, tiempo de uso, madurez espiritual ni contenido de estudios. Las actualizaciones de lectura pueden incluir cambios de progreso.')}</p>
   <h3 className="font-serif text-ivory-100">{tr('Church and community adoption','Adopción en iglesias y comunidades')}</h3>
   {cards<keyof typeof community>(community,value.community)}
   <p className="text-ivory-500 text-xs">{tr('Membership counts describe current stored relationships, not verified attendance or church registration. Publishing metric uses currently published records from the last 30 days.','Los recuentos de membresía describen relaciones guardadas actuales, no asistencia verificada ni registro de iglesias. La métrica de publicación usa registros actualmente publicados de los últimos 30 días.')}</p>
   <h3 className="font-serif text-ivory-100">{tr('Operational status','Estado operativo')}</h3>
   <div className="rounded-xl bg-ink-900 p-3 space-y-2 text-sm text-ivory-300">
    <p>{value.operations.campaigns_paused?tr('Campaigns paused at snapshot','Campañas pausadas en la instantánea'):tr('Campaign controls available at snapshot; separate authorization required','Controles de campaña disponibles en la instantánea; se requiere autorización separada')}</p>
    <p>{tr('Production marketing email and push locked','Correo comercial y push de producción bloqueados')}</p>
    <p>{tr('Unresolved administrative delivery locks','Bloqueos de envío administrativo sin resolver')}: {value.operations.unresolved_test_guards}</p>
   </div>
   {cards<keyof typeof ops>(ops,value.operations)}
   <p className="text-ivory-500 text-xs">{tr('Job ranges count records, not unique accounts. Outstanding means currently pending or claimed/sending regardless of age. Provider acceptance does not prove receipt. This is not uptime monitoring, provider health or end-to-end delivery testing.','Los rangos cuentan registros, no cuentas únicas. Pendiente incluye tareas pendientes o reclamadas/en envío sin importar su antigüedad. La aceptación del proveedor no demuestra recepción. Esto no mide disponibilidad, salud del proveedor ni pruebas de entrega de extremo a extremo.')}</p>
   <p className="text-ivory-500 text-xs">{tr('A range of 0–4 intentionally does not distinguish zero from a small count. No new telemetry or private prayer, AI conversation, child or family information is used.','El rango 0–4 no distingue intencionadamente cero de un recuento pequeño. No se usa nueva telemetría ni información privada de oraciones, conversaciones con IA, menores o familias.')}</p>
  </>}
 </section>;
}
