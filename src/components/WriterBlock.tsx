import {useEffect,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useLanguage} from '@/lib/i18n';

export default function WriterBlock({id}:{id:string}) {
  const es=useLanguage().language==='es';
  const [value,setValue]=useState<boolean|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{
    let active=true;
    async function refresh(){
      try{
        const {data,error}=await supabase.rpc('reported_block_state',{p_id:id});
        if(active && !error && typeof data==='boolean')setValue(data);
        if(active && error)setFailed(true);
      }catch{if(active)setFailed(true)}
    }
    void refresh();
    return ()=>{active=false};
  },[id]);
  async function toggle(){
    if(lock.current || value===null)return;
    lock.current=true;setBusy(true);setFailed(false);
    try{
      const {data,error}=await supabase.rpc('block_reported_writer',{p_id:id,p_block:!value});
      if(error || data!==!value)throw Error();
      setValue(data);
    }catch{setFailed(true)}
    finally{lock.current=false;setBusy(false)}
  }
  return <>
    {value!==null && <button type="button" className="btn-secondary mt-3" disabled={busy} onClick={()=>void toggle()}>
      {value?(es?'Desbloquear al autor':'Unblock author'):(es?'Bloquear al autor':'Block author')}
    </button>}
    {value && <p role="status">{es?'Autor bloqueado. Vuelve a abrir la lista para actualizarla. Guarda la referencia para desbloquearlo en Tu perfil.':'Author blocked. Reopen the list to refresh it. Save the reference to unblock under You.'}</p>}
    {failed && <p role="alert">{es?'No se pudo confirmar el bloqueo. Consulta la denuncia de nuevo.':'Block state unavailable. Check the report again.'}</p>}
  </>;
}
