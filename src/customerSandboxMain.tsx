import {useEffect, useState, type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {Capacitor} from '@capacitor/core';
import {supabase} from './lib/customerSandboxSession';
import CustomerSandboxMembership from './screens/CustomerSandboxMembership';
import './index.css';

function SandboxApp(){
  const [es,setEs]=useState(navigator.language.startsWith('es'));
  const [signedIn,setSignedIn]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const t=(en:string,spanish:string)=>es?spanish:en;
  useEffect(()=>{
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>setSignedIn(!!session));
    return ()=>data.subscription.unsubscribe();
  },[]);
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy || Capacitor.getPlatform()!=='ios')return;
    const form=new FormData(event.currentTarget);
    event.currentTarget.reset();
    setBusy(true);setFailed(false);
    try{
      const {error}=await supabase.auth.signInWithPassword({
        email:String(form.get('email')).trim(),password:String(form.get('password')),
      });
      if(error)setFailed(true);
    }catch{setFailed(true);}finally{setBusy(false);}
  }
  // Memory-only credentials. Reload discards the entire client even on network failure.
  async function leave(){
    try{await supabase.auth.signOut({scope:'local'});}finally{location.reload();}
  }
  return <div lang={es?'es':'en'} className="mx-auto max-w-lg min-h-screen text-ivory-100 px-4"
      style={{paddingTop:'calc(env(safe-area-inset-top) + 18px)',paddingBottom:'calc(env(safe-area-inset-bottom) + 32px)',overflowY:'auto',height:'100dvh'}}>
    <header className="flex justify-between items-center">
      <strong>SOLAPATH · Sandbox</strong>
      <button className="btn-secondary" onClick={()=>setEs(!es)}>{es?'English':'Español'}</button>
    </header>
    {signedIn?<CustomerSandboxMembership es={es} onBack={()=>void leave()}/>:
      <form onSubmit={login} className="premium-card mt-8 p-5 space-y-4">
        <h1 className="font-serif text-2xl">{t('Staging sign-in','Acceso de prueba')}</h1>
        <p>{t('Use the designated Staging test account only. Sign in again after closing the app.',
          'Usa solo la cuenta de prueba designada. Vuelve a iniciar sesión después de cerrar la aplicación.')}</p>
        <label className="block">{t('Test email','Correo de prueba')}
          <input type="email" name="email" required autoCapitalize="none" autoComplete="off" className="input-field mt-2"/></label>
        <label className="block">{t('Test password','Contraseña de prueba')}
          <input name="password" type="password" required autoComplete="off" className="input-field mt-2"/></label>
        <button className="btn-secondary w-full" disabled={busy||Capacitor.getPlatform()!=='ios'}>
          {t('Sign in on iPhone','Iniciar sesión en iPhone')}</button>
        {failed&&<p role="alert">{t('Sign-in unavailable. Check the Staging account.','No se pudo iniciar sesión. Revisa la cuenta de prueba.')}</p>}
      </form>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<SandboxApp/>);
