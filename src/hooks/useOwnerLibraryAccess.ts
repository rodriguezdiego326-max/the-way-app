import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {getAppAdminRole} from '@/lib/appAdminEngine';
import {checkOwnerLibrary,libraryAccess,type LibraryCheck,type LibraryScope} from '@/lib/ownerLibraryAccess';

async function currentIdentity(){
 const result=await supabase.auth.getSession();
 if(result.error)return null;
 return result.data.session?.user.id??null;
}
export function useOwnerLibraryAccess(userId:string|null,scope:LibraryScope|null){
 const [check,setCheck]=useState<LibraryCheck|null>(null);
 useEffect(()=>{
  if(!userId||!scope){setCheck(null);return;}
  let active=true,sequence=0;
  const refresh=()=>{
   const ticket=++sequence;
   setCheck(null);
   void checkOwnerLibrary(userId,currentIdentity,getAppAdminRole).then(allowed=>{
    if(active&&ticket===sequence)setCheck({userId,scope,allowed});
   });
  };
  // Do not await auth methods within an auth listener callback.
  const {data}=supabase.auth.onAuthStateChange(event=>{
   if(event==='INITIAL_SESSION')return;
   sequence++;
   setCheck(null);
   if(event!=='SIGNED_OUT')queueMicrotask(()=>{if(active)refresh();});
  });
  const visible=()=>{if(document.visibilityState==='visible')refresh();};
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',visible);
  refresh();
  return ()=>{active=false;sequence++;data.subscription.unsubscribe();window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};
 },[userId,scope]);
 return libraryAccess(userId,scope,check);
}
