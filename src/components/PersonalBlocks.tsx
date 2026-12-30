import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useLanguage} from '@/lib/i18n';

type Row={reference:string;blocked_at:string};
export default function PersonalBlocks(){
  const es=useLanguage().language==='es';
  const [rows,setRows]=useState<Row[]|null>(null);
  const [choice,setChoice]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const version=useRef(0);
  useEffect(()=>{
    function clear(){version.current++;setRows(null);setChoice('');setBusy(false);setError(false)}
    const {data}=supabase.auth.onAuthStateChange(clear);
    return ()=>{data.subscription.unsubscribe()};
  },[]);
  async function refresh(ref?:string){
    const current=++version.current;
    setBusy(true);setError(false);setChoice('');setRows(null);
    try{
      if(ref){
        const result=await supabase.rpc('clear_personal_block',{p_reference:ref});
        if(result.error||result.data!==true)throw Error();
      }
      if(current!==version.current)return;
      const {data,error}=await supabase.rpc('list_personal_blocks');
      if(error||!Array.isArray(data))throw Error();
      if(current===version.current)setRows(data);
    }catch{if(current===version.current)setError(true)}
    finally{if(current===version.current)setBusy(false)}
  }
  return <section className="premium-card p-4 my-3">
    <button className="btn-ghost" type="button" disabled={busy} onClick={()=>void refresh()}>{es?'Consultar bloqueos':'View blocked accounts'}</button>
    {error && <p role="alert">{es?'Vuelve a consultar para confirmar.':'Reload to confirm the change.'}</p>}
    {rows?.length===0 && <p>{es?'Sin bloqueos':'No blocked accounts'}</p>}
    {rows?.map(row=><div className="border-t mt-2 py-2" key={row.reference}>
      <p>{new Date(row.blocked_at).toLocaleString()} · {row.reference.slice(0,8)}</p>
      {choice===row.reference?<><button className="btn-secondary" type="button" onClick={()=>void refresh(row.reference)}>{es?'Confirmar desbloqueo':'Confirm unblock'}</button>
      <button className="btn-ghost" type="button" onClick={()=>setChoice('')}>{es?'Cancelar':'Cancel'}</button></>:
      <button className="btn-ghost" type="button" onClick={()=>setChoice(row.reference)}>{es?'Desbloquear':'Unblock'}</button>}
    </div>)}
    {rows && <button className="btn-ghost" type="button" onClick={()=>{setChoice('');setRows(null)}}>{es?'Ocultar lista':'Hide list'}</button>}
  </section>;
}
