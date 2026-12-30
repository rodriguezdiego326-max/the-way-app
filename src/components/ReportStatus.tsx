import WriterBlock from './WriterBlock';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export default function ReportStatus() {
  const es=useLanguage().language==='es';
  const [id,setId]=useState('');
  const [verified,setVerified]=useState(false);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const version=useRef(0);
  useEffect(()=>{
    function clear(){version.current++;setId('');setVerified(false);setMessage('');setBusy(false)}
    const {data}=supabase.auth.onAuthStateChange(clear);
    function invalidate(){version.current++}
    return ()=>{invalidate();data.subscription.unsubscribe()};
  },[]);
  async function check(){
    const current=++version.current;
    setBusy(true);setVerified(false);setMessage('');
    try{
      const {data,error}=await supabase.rpc('my_community_report_status',{p_id:id.trim()});
      if(current!==version.current)return;
      if(error||!['new','reviewed','resolved'].includes(data))throw Error();
      setVerified(true);
      setMessage(data==='new'?(es?'Denuncia recibida':'Report received'):
        data==='reviewed'?(es?'Denuncia revisada':'Report reviewed'):(es?'Revisión finalizada':'Review complete'));
    }catch{if(current===version.current)setMessage(es?'No se pudo confirmar el estado.':'Status could not be confirmed.')}
    finally{if(current===version.current)setBusy(false)}
  }
  return <details className="premium-card p-4 my-3">
    <summary>{es?'Consultar una denuncia':'Check a report'}</summary>
    <label>{es?'Referencia':'Report reference'}
      <input className="input-field my-2" autoComplete="off" spellCheck={false} maxLength={36} disabled={busy} value={id}
        onChange={e=>{setId(e.target.value);setVerified(false);setMessage('')}}/>
    </label>
    <button type="button" className="btn-secondary" onClick={()=>void check()}
      disabled={busy||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id.trim())}>
      {es?'Consultar estado':'Check status'}</button>
    <p role="status">{message}</p>
    {verified && <WriterBlock key={id} id={id.trim()}/> }
  </details>;
}
