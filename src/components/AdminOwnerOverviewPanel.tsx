import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';
import AdminOwnerInsightsPanel from '@/components/AdminOwnerInsightsPanel';

const fields = ['registered_accounts','profiles_created','onboarding_completed','onboarding_incomplete','profiles_missing','profiles_incomplete','registrations_7d','registrations_previous_7d','registrations_30d','recent_signins_7d','recent_signins_30d'] as const;
type Overview = Record<typeof fields[number],number> & {as_of:string};
const isCount=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function parse(v:unknown):Overview {
 if(typeof v!=='object'||v===null||Array.isArray(v))throw new Error('invalid overview');
 const r=v as Record<string,unknown>;
 if(r.scope!=='app_owner'||r.schema_version!==1||r.includes_admin_and_test_accounts!==true||r.activity_measure!=='last_sign_in'||r.new_telemetry_enabled!==false||typeof r.as_of!=='string'||!Number.isFinite(Date.parse(r.as_of))||!fields.every(k=>isCount(r[k])))throw new Error('invalid overview');
 const d=r as unknown as Overview;
 if(d.onboarding_completed+d.onboarding_incomplete!==d.registered_accounts||d.profiles_created+d.profiles_missing!==d.registered_accounts||d.onboarding_completed+d.profiles_incomplete!==d.profiles_created||d.profiles_missing+d.profiles_incomplete!==d.onboarding_incomplete||d.registrations_7d+d.registrations_previous_7d>d.registrations_30d||d.registrations_30d>d.registered_accounts||d.recent_signins_7d>d.recent_signins_30d||d.recent_signins_30d>d.registered_accounts)throw new Error('inconsistent overview');
 return d;
}

export default function AdminOwnerOverviewPanel(){
 const {language}=useLanguage(),es=language==='es';
 const tr=(en:string,sp:string)=>es?sp:en;
 const [overview,setOverview]=useState<Overview|null>(null);
 const [busy,setBusy]=useState(true);
 const [failed,setFailed]=useState(false);
 const seq=useRef(0),lock=useRef(false);
 const load=useCallback(async()=>{
  if(lock.current)return;
  lock.current=true;
  const ticket=++seq.current;
  setBusy(true);setFailed(false);setOverview(null);
  try{
   const {data,error}=await supabase.rpc('app_owner_overview');
   if(error)throw error;
   const parsed=parse(data);
   if(ticket===seq.current)setOverview(parsed);
  }catch{if(ticket===seq.current){setOverview(null);setFailed(true);}}
  finally{if(ticket===seq.current){lock.current=false;setBusy(false);}}
 },[]);
 useEffect(()=>{void load();return()=>{seq.current+=1;lock.current=false;};},[load]);
 const number=(n:number)=>n.toLocaleString(es?'es-US':'en-US');
 const percent=overview&&overview.registered_accounts>0?Math.round(100*overview.onboarding_completed/overview.registered_accounts):null;
 return <div className="space-y-4"><section className="premium-card p-4 space-y-4">
  <h2 className="font-serif text-xl text-ivory-100">{tr('SOLAPATH Owner Dashboard','Panel del propietario de SOLAPATH')}</h2>
  <p className="text-ivory-400 text-sm">{tr('Read-only account growth and onboarding overview. Requires a live App Owner MFA session.','Resumen de solo lectura del crecimiento de cuentas y la incorporación. Requiere una sesión MFA activa del propietario de la aplicación.')}</p>
  <button type="button" className="btn-secondary w-full" disabled={busy} onClick={()=>void load()}>{busy?tr('Loading…','Cargando…'):tr('Refresh dashboard','Actualizar panel')}</button>
  {busy&&<p role="status" className="text-ivory-400 text-sm">{tr('Checking aggregate counts…','Verificando recuentos agregados…')}</p>}
  {failed&&<p role="alert" className="text-red-400 text-sm">{tr('Dashboard unavailable. Refresh or verify your administrator session. Missing data is not zero.','Panel no disponible. Actualiza o verifica tu sesión de administrador. Los datos ausentes no equivalen a cero.')}</p>}
  {overview&&!busy&&<>
   <p className="text-ivory-500 text-xs">{tr('Snapshot (UTC)','Instantánea (UTC)')}: {new Date(overview.as_of).toISOString()}</p>
   <p className="text-ivory-400 text-xs">{tr('Counts include current non-anonymous, non-deleted accounts, including administrators and test accounts. These are accounts, not unique people.','Los recuentos incluyen cuentas actuales no anónimas y no eliminadas, incluidas las de administradores y de prueba. Son cuentas, no personas únicas.')}</p>
   <div className="grid grid-cols-2 gap-2">
    {([[overview.registered_accounts,tr('Registered accounts','Cuentas registradas')],[overview.onboarding_completed,tr('Onboarding complete','Incorporación completada')],[overview.registrations_7d,tr('Registrations · 7 days','Registros · 7 días')],[overview.recent_signins_7d,tr('Recent sign-ins · 7 days','Inicios de sesión recientes · 7 días')]] as const).map(([value,label])=><div key={label} className="rounded-xl bg-ink-900 p-3"><p className="font-serif text-2xl text-ivory-100">{number(value)}</p><p className="text-ivory-400 text-xs">{label}</p></div>)}
   </div>
   <h3 className="font-serif text-ivory-100">{tr('Onboarding funnel','Proceso de incorporación')}</h3>
   <div className="rounded-xl bg-ink-900 p-3 space-y-2">
    {([[overview.registered_accounts,tr('Retained registered accounts','Cuentas registradas conservadas')],[overview.profiles_created,tr('Profile created','Perfil creado')],[overview.onboarding_completed,tr('Onboarding completed','Incorporación completada')]] as const).map(([value,label])=><div key={label} className="space-y-1"><div className="flex justify-between gap-2 text-sm text-ivory-300"><span>{label}</span><span>{number(value)}</span></div><div aria-hidden="true" className="h-2 rounded-full bg-ink-700 overflow-hidden"><div className="h-full rounded-full bg-gold-400" style={{width:(overview.registered_accounts?100*value/overview.registered_accounts:0)+'%'}}/></div></div>)}
    <p className="text-ivory-200 text-sm">{tr('Current completion rate','Tasa de finalización actual')}: {percent===null?tr('Not applicable','No aplicable'):percent+'%'}</p>
    <p className="text-ivory-400 text-xs">{tr('No profile yet','Aún sin perfil')}: {number(overview.profiles_missing)} · {tr('Profile not completed','Perfil sin completar')}: {number(overview.profiles_incomplete)}</p>
   </div>
   <h3 className="font-serif text-ivory-100">{tr('Account growth and sign-in recency','Crecimiento de cuentas e inicios de sesión recientes')}</h3>
   <div className="rounded-xl bg-ink-900 p-3 text-sm text-ivory-300 space-y-2">
    <p>{tr('Registrations in last 7 days','Registros en los últimos 7 días')}: {number(overview.registrations_7d)}</p>
    <p>{tr('Registrations in preceding 7 days','Registros en los 7 días anteriores')}: {number(overview.registrations_previous_7d)}</p>
    <p>{tr('Registrations in last 30 days','Registros en los últimos 30 días')}: {number(overview.registrations_30d)}</p>
    <p>{tr('Accounts signed in within 30 days','Cuentas con inicio de sesión en 30 días')}: {number(overview.recent_signins_30d)}</p>
    <p className="text-ivory-500 text-xs">{tr('Rolling periods use retained account creation dates. Sign-in recency is not daily or monthly app activity, session time, retention, or discipleship engagement.','Los períodos móviles usan las fechas de creación de cuentas conservadas. Los inicios de sesión recientes no equivalen a actividad diaria o mensual, tiempo de sesión, retención ni participación en discipulado.')}</p>
   </div>
   <p className="text-ivory-400 text-xs">{tr('No new activity tracking, private conversations, prayers, family details, or individual user data are collected or shown by this dashboard.','Este panel no recopila ni muestra nuevo seguimiento de actividad, conversaciones privadas, oraciones, datos familiares ni datos individuales de usuarios.')}</p>
  </>}
 </section><AdminOwnerInsightsPanel /></div>;
}
