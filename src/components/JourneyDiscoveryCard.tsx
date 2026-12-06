import { useState } from 'react';
import type { Profile } from '@/lib/types';
import { useLanguage } from '@/lib/i18n';

export type DiscoveryDestination='walk'|'bible'|'ask'|'prayer'|'family'|'together'|'my_church'|'reach'|'app_guide'|'purpose_film';
const plan=[
 {destination:'walk',en:['Begin with Scripture','Take your Today’s Walk. Read the passage slowly and consider what it teaches about God.'],es:['Comienza con la Escritura','Haz tu caminata de hoy. Lee el pasaje despacio y considera qué enseña acerca de Dios.']},
 {destination:'bible',en:['Read in context','Open the Bible, read the surrounding passage and consider the author’s meaning.'],es:['Lee en contexto','Abre la Biblia, lee el pasaje en su contexto y considera la intención del autor.']},
 {destination:'prayer',en:['Respond in prayer','Thank God for His Word and bring your needs before Him.'],es:['Responde en oración','Da gracias a Dios por Su Palabra y presenta tus necesidades ante Él.']},
 {destination:'ask',en:['Seek understanding','Bring a biblical question to Ask and examine its answer against Scripture.'],es:['Busca entendimiento','Lleva una pregunta bíblica a Preguntar y examina la respuesta a la luz de la Escritura.']},
 {destination:'family',en:['Share what you are learning','If appropriate for your household, explore a family discussion. You can also share a passage with a trusted friend.'],es:['Comparte lo que aprendes','Si es apropiado para tu hogar, explora una conversación familiar. También puedes compartir un pasaje con un amigo de confianza.']},
 {destination:'my_church',en:['Connect with the local church','Explore My Church and consider how to participate in your local church beyond the app.'],es:['Conéctate con la iglesia local','Explora Mi Iglesia y considera cómo participar en tu iglesia local más allá de la aplicación.']},
 {destination:'walk',en:['Reflect and continue','Return to Today, revisit what you learned and choose a sustainable rhythm in Scripture and prayer.'],es:['Reflexiona y continúa','Vuelve a Hoy, repasa lo aprendido y elige un ritmo sostenible de lectura bíblica y oración.']},
] as const;
const discovery=[
 ['bible','Bible','Biblia'],['ask','Ask','Preguntar'],['prayer','Prayer','Oración'],['family','Family','Familia'],['together','Together','Juntos'],['my_church','My Church','Mi Iglesia'],['reach','REACH','Alcance'],['app_guide','Full app guide','Guía completa'],['purpose_film','What is SOLAPATH?','¿Qué es SOLAPATH?'],
] as const;
export default function JourneyDiscoveryCard({profile,onOpen}:{profile:Profile;onOpen:(destination:DiscoveryDestination)=>void}){
 const {language}=useLanguage();
 const es=language==='es',tr=(en:string,sp:string)=>es?sp:en;
 const [open,setOpen]=useState(false),[day,setDay]=useState(0),[features,setFeatures]=useState(false);
 const item=plan[day],copy=es?item.es:item.en;
 const minutes=Number.isFinite(profile.available_time_minutes)&&profile.available_time_minutes>0?profile.available_time_minutes:7;
 const depth=profile.theological_depth==='deep_study'?tr('Deep study','Estudio profundo'):profile.theological_depth==='study'?tr('Study','Estudio'):tr('Simple','Sencillo');
 return <section className="premium-card p-4 space-y-3">
  <h2 className="font-serif text-lg text-ivory-100">{tr('Begin or return to your journey','Comienza o retoma tu camino')}</h2>
  <p className="text-ivory-400 text-xs">{tr('An optional seven-day guide. Start anywhere, at your own pace.','Una guía opcional de siete días. Comienza donde quieras, a tu propio ritmo.')}</p>
  <button type="button" className="btn-secondary w-full" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?tr('Hide journey','Ocultar camino'):tr('Explore the first-week journey','Explorar el camino de la primera semana')}</button>
  {open&&<div className="space-y-3">
   <p className="text-ivory-300 text-xs">{tr('Your preferred rhythm','Tu ritmo preferido')}: {minutes} min · {depth}</p>
   <div className="flex flex-wrap gap-2">{plan.map((_,i)=><button key={i} type="button" aria-label={tr('Day','Día')+' '+(i+1)} aria-pressed={day===i} className={'rounded-lg px-3 py-2 text-sm border '+(day===i?'border-gold-400 text-gold-200':'border-ink-700 text-ivory-300')} onClick={()=>setDay(i)}>{i+1}</button>)}</div>
   <h3 className="font-serif text-ivory-100">{copy[0]}</h3><p className="text-ivory-400 text-sm">{copy[1]}</p>
   <button type="button" className="btn-primary w-full" onClick={()=>onOpen(item.destination)}>{tr('Open suggested feature','Abrir función sugerida')}</button>
   <p className="text-ivory-500 text-xs">{tr('Suggestions, not tracked milestones. No streaks or spiritual scores.','Sugerencias, no metas registradas. Sin rachas ni puntuaciones espirituales.')}</p>
  </div>}
  <button type="button" className="btn-secondary w-full" aria-expanded={features} onClick={()=>setFeatures(v=>!v)}>{features?tr('Hide features','Ocultar funciones'):tr('Discover SOLAPATH features','Descubrir funciones de SOLAPATH')}</button>
  {features&&<div className="grid grid-cols-2 gap-2">{discovery.map(([id,en,sp])=><button key={id} type="button" className="btn-secondary text-xs w-full" onClick={()=>onOpen(id)}>{tr(en,sp)}</button>)}</div>}
 </section>;
}
