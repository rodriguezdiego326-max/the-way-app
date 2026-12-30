import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useLanguage} from '@/lib/i18n';
import AdminMfaGate from './AdminMfaGate';
import CommunityReview from './CommunityReview';

export default function SafetyAccess({profileId}:{profileId:string}) {
  const es=useLanguage().language==='es';
  const [eligible,setEligible]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    let active=true;
    async function check(){
      try{
        const result=await supabase.rpc('is_safety_reviewer');
        if(active)setEligible(!result.error && result.data===true);
      }catch{if(active)setEligible(false)}
    }
    void check();
    const clear=()=>{if(document.hidden)setOpen(false);else void check()};
    document.addEventListener('visibilitychange',clear);
    const {data}=supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){setOpen(false);setEligible(false)}});
    return ()=>{active=false;document.removeEventListener('visibilitychange',clear);data.subscription.unsubscribe()};
  },[]);
  if(!eligible)return null;
  return open ? <AdminMfaGate safetyOnly currentProfileId={profileId} onBack={()=>setOpen(false)}>
    <button type="button" className="btn-ghost" onClick={()=>setOpen(false)}>{es?'Cerrar revisión':'Exit review'}</button>
    <CommunityReview/>
  </AdminMfaGate> : <button type="button" className="btn-secondary" onClick={()=>setOpen(true)}>{es?'Moderación de la comunidad':'Community moderation'}</button>;
}
