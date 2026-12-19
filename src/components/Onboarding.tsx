import { useState } from 'react';
import OnboardingReminderCard from './OnboardingReminderCard';
import type { ReminderCardModel } from '@/hooks/useOnboardingReminders';
import { ChevronRight } from 'lucide-react';
import { vibrate } from '@/lib/utils';
import type { Profile, TheologicalDepth } from '@/lib/types';
import { useLanguage, type AppLanguage } from '@/lib/i18n';
import { initialSetup } from '@/lib/onboardingSetup';
import AccountDeletionScreen from '@/screens/AccountDeletionScreen';

interface OnboardingProps {
 account?:{id:string;email?:string}|null;
 onSignOut?:()=>void;
 reminders:ReminderCardModel;
 onComplete:(data:OnboardingData)=>void;
 saving?:boolean;
 error?:string|null;
 existingProfile?:Profile|null;
 onLanguageChoice?:(language:AppLanguage)=>void;
}
export interface OnboardingData {
 app_language:AppLanguage;
 display_name:string;
 life_stage:string;
 season:string;
 preferred_translation:string;
 theological_depth:TheologicalDepth;
 available_time_minutes:number;
 bible_familiarity:string;
 memory_enabled:boolean;
}
const stages=[['Student','Estudiante'],['Young adult','Adulto joven'],['Married','Casado/a'],['Parent of young children','Padre o madre de niños pequeños'],['Parent of teens','Padre o madre de adolescentes'],['Empty nest','Nido vacío'],['Retired','Jubilado/a']] as const;
const seasons=[['Growing','Creciendo'],['Dry','Sequedad espiritual'],['Busy','Ocupado/a'],['Grieving','En duelo'],['New to faith','Nuevo/a en la fe'],['Returning to faith','Regresando a la fe'],['Steady','Estable']] as const;
const familiarity=[['New to the Bible','Nuevo/a en la Biblia'],['Some familiarity','Algo de familiaridad'],['Comfortable','Familiarizado/a'],['Experienced','Con experiencia'],['Studied deeply','Estudio profundo']] as const;
const depths=[['simple','Simple','Sencillo'],['study','Study','Estudio'],['deep_study','Deep study','Estudio profundo']] as const;
const times=[5,7,10,15,20];
export default function Onboarding({account,onSignOut,onComplete,saving,error,reminders,existingProfile=null,onLanguageChoice}:OnboardingProps){
 const {language}=useLanguage();
 const [deletionFor,setDeletionFor]=useState<string|null>(null);
 const [step,setStep]=useState(0);
 const [data,setData]=useState(()=>initialSetup(language,existingProfile));
 const [personalize,setPersonalize]=useState(false);
 const es=data.app_language==='es';
 const tr=(en:string,sp:string)=>es?sp:en;
 const update=(patch:Partial<OnboardingData>)=>setData(old=>({...old,...patch}));
 const next=()=>{
  if(saving||(step===1&&!data.display_name.trim()))return;
  vibrate(8);
  if(step===2){if(data.display_name.trim())onComplete(data);}
  else setStep(s=>s+1);
 };
 const pickClass=(chosen:boolean)=>'px-3 py-3 rounded-xl border text-sm '+(chosen?'bg-gold-500/10 border-gold-500/40 text-ivory-50':'bg-ink-800/40 border-ink-700/40 text-ivory-300');
 function optionalChoice(label:string,value:string,options:readonly (readonly [string,string])[],change:(v:string)=>void){
  return <label className="block text-sm text-ivory-300">{label}<select disabled={saving} className="input-field w-full mt-2" value={value} onChange={e=>change(e.target.value)}>
   <option value="">{tr('Prefer not to say','Prefiero no responder')}</option>
   {value&&!options.some(([v])=>v===value)&&<option value={value}>{value}</option>}
   {options.map(([v,sp])=><option key={v} value={v}>{es?sp:v}</option>)}
  </select></label>;
 }
 const languagePicker=<div className="grid grid-cols-2 gap-3">{(['en','es'] as const).map(v=><button type="button" key={v} aria-pressed={data.app_language===v} disabled={saving} className={pickClass(data.app_language===v)} onClick={()=>{onLanguageChoice?.(v);update({app_language:v,preferred_translation:v===data.app_language?data.preferred_translation:v==='es'?'RV1909':'WEB'});}}>{v==='en'?'English':'Español'}</button>)}</div>;
 if(account && deletionFor===account.id) {
  return <AccountDeletionScreen key={account.id} userId={account.id} accountEmail={account.email}
    language={data.app_language} onBack={()=>setDeletionFor(null)} />;
 }
 if(account && error==='account_closure_pending') {
  return <main className="app-container bg-ink-950 bg-parchment h-[100dvh] overflow-y-auto px-6 py-12 safe-top safe-bottom">
   <section className="max-w-md mx-auto space-y-5 mt-8">
    <p className="ui-label">{tr('Account options','Opciones de cuenta')}</p>
    {languagePicker}
    <h1 className="font-serif text-3xl text-ivory-50">{tr('Your profile was removed','Se eliminó tu perfil')}</h1>
    <p role="alert" className="text-ivory-300">{tr('Your sign-in still exists. Review the deletion request to finish removing it. Deleting your account does not cancel your Apple subscription.','Tu acceso sigue activo. Revisa la solicitud de eliminación para terminar de eliminarlo. Eliminar tu cuenta no cancela tu suscripción de Apple.')}</p>
    <button type="button" className="btn-primary w-full" disabled={saving} onClick={()=>setDeletionFor(account.id)}>{tr('Review account deletion','Revisar la eliminación de la cuenta')}</button>
    {onSignOut && <button type="button" className="btn-secondary w-full" disabled={saving} onClick={onSignOut}>{tr('Sign out','Cerrar sesión')}</button>}
   </section>
  </main>;
 }
 return <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col overflow-hidden">
  <header className="px-6 pt-12 pb-3 safe-top shrink-0 space-y-2">
   <p className="ui-label">{tr('Your setup','Tu configuración')} · {step+1}/3</p>
   <div className="flex gap-1.5" aria-hidden="true">{[0,1,2].map(i=><div key={i} className={'h-1 flex-1 rounded-full '+(i<=step?'bg-gold-400/70':'bg-ink-700')}/>)}</div>
  </header>
  <main className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5" key={step}>
   {step===0&&<>
    <h1 className="font-serif text-4xl text-ivory-50">{tr('Welcome to SOLAPATH','Bienvenido a SOLAPATH')}</h1>
    <p className="text-ivory-400">{tr('Scripture for the road ahead. Begin with God’s Word, prayer and a daily walk at your own pace.','Escritura para el camino por delante. Comienza con la Palabra de Dios, la oración y una caminata diaria a tu propio ritmo.')}</p>
    <h2 className="font-serif text-xl text-ivory-100">{tr('Choose your language','Elige tu idioma')}</h2>
    {languagePicker}
    <p className="text-ivory-500 text-sm">{tr('You can change language and Bible preferences later.','Puedes cambiar el idioma y las preferencias bíblicas después.')}</p>
    {account && <details className="border-t border-ink-700/60 text-sm text-ivory-300">
     <summary className="cursor-pointer py-4">{tr('Account options','Opciones de cuenta')}</summary>
     <div className="space-y-3">
      {account.email && <p className="break-all">{account.email}</p>}
      <p className="text-ivory-400">{tr('If account deletion was interrupted, you can finish it here without setting up a profile.','Si se interrumpió la eliminación de tu cuenta, puedes completarla aquí sin configurar un perfil.')}</p>
      {onSignOut && <button type="button" disabled={saving} onClick={onSignOut} className="btn-secondary w-full">{tr('Sign out','Cerrar sesión')}</button>}
      <button type="button" disabled={saving} onClick={()=>setDeletionFor(account.id)} className="btn-secondary w-full text-error border-error/30">{tr('Delete My Account','Eliminar mi cuenta')}</button>
     </div>
    </details>}
   </>}
   {step===1&&<>
    <h1 className="font-serif text-3xl text-ivory-50">{tr('Your discipleship journey','Tu camino de discipulado')}</h1>
    <label className="block text-ivory-200 text-sm">{tr('What may we call you?','¿Cómo podemos llamarte?')}<input type="text" className="input-field w-full mt-2" value={data.display_name} maxLength={100} autoComplete="nickname" disabled={saving} onChange={e=>update({display_name:e.target.value})} placeholder={tr('Your name','Tu nombre')}/></label>
    <p className="text-ivory-300 text-sm">{tr('How much time would you like to set aside?','¿Cuánto tiempo te gustaría dedicar?')}</p>
    <div className="flex flex-wrap gap-2">{times.map(t=><button key={t} type="button" disabled={saving} aria-pressed={t===data.available_time_minutes} className={pickClass(t===data.available_time_minutes)} onClick={()=>update({available_time_minutes:t})}>{t} min</button>)}</div>
    <button type="button" disabled={saving} aria-expanded={personalize} className="btn-secondary w-full" onClick={()=>setPersonalize(v=>!v)}>{personalize?tr('Hide optional personalization','Ocultar personalización opcional'):tr('Personalize more (optional)','Personalizar más (opcional)')}</button>
    {personalize&&<div className="space-y-4 premium-card p-4">
     {optionalChoice(tr('Life stage','Etapa de vida'),data.life_stage,stages,v=>update({life_stage:v}))}
     {optionalChoice(tr('Current season','Temporada actual'),data.season,seasons,v=>update({season:v}))}
     {optionalChoice(tr('Bible familiarity','Familiaridad con la Biblia'),data.bible_familiarity,familiarity,v=>update({bible_familiarity:v}))}
     <label className="block text-sm text-ivory-300">{tr('Study depth','Profundidad de estudio')}<select disabled={saving} className="input-field w-full mt-2" value={data.theological_depth} onChange={e=>update({theological_depth:e.target.value as TheologicalDepth})}>{depths.map(([v,en,sp])=><option key={v} value={v}>{tr(en,sp)}</option>)}</select></label>
    </div>}
    <p className="text-ivory-500 text-xs">{tr('Personalization is optional. You can edit your Life & Faith Profile later.','La personalización es opcional. Puedes editar tu perfil de vida y fe después.')}</p>
    <OnboardingReminderCard model={reminders} language={data.app_language}/>
   </>}
   {step===2&&<>
    <h1 className="font-serif text-3xl text-ivory-50">{tr('Begin walking in Scripture','Comienza a caminar en la Escritura')}</h1>
    <p className="text-ivory-400 text-sm">{tr('Your daily walk is ready to begin. Choose how SOLAPATH remembers your context.','Tu caminata diaria está lista para comenzar. Elige cómo SOLAPATH recuerda tu contexto.')}</p>
    <label className="premium-card p-4 flex items-start gap-3"><input type="checkbox" checked={data.memory_enabled} disabled={saving} onChange={e=>update({memory_enabled:e.target.checked})}/><span><span className="block font-medium text-ivory-100">{tr('Remember my context (optional)','Recordar mi contexto (opcional)')}</span><span className="block mt-2 text-ivory-400 text-xs">{tr('You can use SOLAPATH without memory. You can review, disable or delete remembered context in Privacy settings. AI processing permission is requested separately when needed.','Puedes usar SOLAPATH sin memoria. Puedes revisar, desactivar o eliminar el contexto recordado en Privacidad. El permiso para procesamiento con IA se solicita por separado cuando sea necesario.')}</span></span></label>
    <div className="premium-card p-4 space-y-2 text-sm text-ivory-300"><p>{tr('Bible translation','Traducción bíblica')}: {data.preferred_translation==='RV1909'?'Reina-Valera 1909 (RV1909)':'World English Bible (WEB)'}</p><p>{tr('Devotional time','Tiempo devocional')}: {data.available_time_minutes} min</p><p className="text-ivory-500 text-xs">{tr('You can watch the introduction and explore the guide later.','Puedes ver la introducción y explorar la guía después.')}</p></div>
   </>}
  </main>
  <footer className="shrink-0 px-6 pt-3 pb-5 safe-bottom space-y-2 bg-ink-950">
   {error&&step===2&&<p role="alert" className="text-error text-sm">{error}</p>}
   <div className="flex items-center justify-between gap-3">
    {step>0?<button type="button" className="btn-secondary" disabled={saving} onClick={()=>setStep(s=>Math.max(0,s-1))}>{tr('Back','Atrás')}</button>:<span/>}
    <button type="button" className="btn-primary" disabled={saving||(step>0&&!data.display_name.trim())} onClick={next}>{saving?tr('Saving…','Guardando…'):step===2?tr('Begin your journey','Comienza tu camino'):tr('Continue','Continuar')}{!saving&&<ChevronRight size={18}/>}</button>
   </div>
  </footer>
 </div>;
}
