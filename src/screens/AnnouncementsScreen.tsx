import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';
import { subscribeToAppResume } from '@/lib/pushNotifications';

type Announcement = {id:string;language:'en'|'es';title:string;body:string;published_at:string;read_at:string|null;is_test:boolean};
export default function AnnouncementsScreen({onClose,onOpenPreferences}:{onClose:()=>void;onOpenPreferences:()=>void}) {
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [items,setItems]=useState<Announcement[]>([]);
 const [consent,setConsent]=useState<boolean|null>(null);
 const [loading,setLoading]=useState(true);
 const [failed,setFailed]=useState(false);
 const [busyId,setBusyId]=useState<string|null>(null);
 const [reload,setReload]=useState(0);
 const lock=useRef(false);
 function refresh(){setItems([]);setConsent(null);setLoading(true);setFailed(false);setReload(n=>n+1);}
 useEffect(()=>{
   let active=true;
   async function load(){
     try{
       const {data,error}=await supabase.rpc('communication_announcements_list');
       if(error||!data||typeof data.opted_in!=='boolean'||!Array.isArray(data.items))throw new Error('inbox unavailable');
       if(active){setConsent(data.opted_in);setItems(data.opted_in?data.items as Announcement[]:[]);setFailed(false);}
     }catch{if(active){setItems([]);setConsent(null);setFailed(true);}}
     finally{if(active)setLoading(false);}
   }
   void load();
   return()=>{active=false;};
 },[reload]);
 useEffect(()=>{
   let active=true;
   let cleanup:(()=>void)|undefined;
   const onResume=()=>{if(active){setItems([]);setConsent(null);setLoading(true);setFailed(false);setReload(n=>n+1);}};
   const onVisibility=()=>{if(document.visibilityState==='visible')onResume();};
   document.addEventListener('visibilitychange',onVisibility);
   void subscribeToAppResume(onResume).then(stop=>{if(active)cleanup=stop;else stop();}).catch(()=>undefined);
   return()=>{active=false;cleanup?.();document.removeEventListener('visibilitychange',onVisibility);};
 },[]);
 async function markRead(id:string){
   if(lock.current||loading||failed||!consent)return;
   lock.current=true;setBusyId(id);
   try{
     const {data,error}=await supabase.rpc('communication_announcements_mark_read',{p_id:id});
     if(error||data!==true)throw new Error('read unavailable');
     refresh();
   }catch{setItems([]);setConsent(null);setFailed(true);}
   finally{lock.current=false;setBusyId(null);}
 }
 return <div className="app-container bg-parchment min-h-screen safe-top safe-bottom pb-8">
   <header className="px-5 py-4 flex items-center gap-3">
     <button type="button" aria-label={tr('Back','Atrás')} onClick={onClose} className="text-ivory-300 p-2"><ArrowLeft size={22}/></button>
     <h1 className="font-serif text-2xl text-ivory-50 flex-1">{tr('Announcements','Anuncios')}</h1>
     <button type="button" aria-label={tr('Refresh announcements','Actualizar anuncios')} disabled={loading||busyId!==null} onClick={refresh} className="p-2 text-gold-400 disabled:opacity-40"><RefreshCw size={19}/></button>
   </header>
   <main className="px-5 space-y-3">
     <p className="text-ivory-400 text-sm">{tr('Announcements from SOLAPATH. Manage your preferences at any time.','Anuncios de SOLAPATH. Administra tus preferencias en cualquier momento.')}</p>
     <button type="button" className="btn-secondary w-full" onClick={onOpenPreferences}>{tr('Announcement preferences','Preferencias de anuncios')}</button>
     {loading?<p role="status" className="text-ivory-400 text-sm">{tr('Loading announcements…','Cargando anuncios…')}</p>:failed?<div role="alert" className="premium-card p-4"><p className="text-red-400 text-sm">{tr('Could not load announcements securely.','No se pudieron cargar los anuncios de forma segura.')}</p><button className="btn-secondary w-full mt-2" onClick={refresh}>{tr('Try again','Reintentar')}</button></div>:!consent?<div className="premium-card p-4"><p className="text-ivory-300 text-sm">{tr('In-app announcements are turned off. You can enable them in Notifications.','Los anuncios en la aplicación están desactivados. Puedes habilitarlos en Notificaciones.')}</p></div>:!items.length?<div className="premium-card p-4 flex gap-3 items-center"><Bell className="text-gold-400" size={20}/><p className="text-ivory-300 text-sm">{tr('No announcements yet.','Aún no hay anuncios.')}</p></div>:<>
       <p className="text-ivory-400 text-xs">{tr('Unread in this inbox','No leídos en este buzón')}: {items.filter(x=>!x.read_at).length}</p>
       {items.map(item=><article key={item.id} className="premium-card p-4 space-y-2 break-words">
         <p className="text-gold-400 text-xs">{item.is_test?tr('Owner-only test','Prueba solo para el propietario'):tr('Announcement','Anuncio')} · {item.read_at?tr('Read','Leído'):tr('Unread','No leído')}</p>
         <h2 className="text-ivory-100 font-medium">{item.title}</h2>
         <p className="text-ivory-300 text-sm whitespace-pre-wrap">{item.body}</p>
         <p className="text-ivory-500 text-xs">{new Date(item.published_at).toLocaleString(language==='es'?'es':'en')} · {item.language==='es'?'Español':'English'}</p>
         {!item.read_at&&<button type="button" disabled={busyId!==null} className="btn-secondary w-full" onClick={()=>void markRead(item.id)}>{tr('Mark as read','Marcar como leído')}</button>}
       </article>)}
     </>}
   </main>
 </div>;
}
