import CommunityReportAction from '@/components/CommunityReportAction';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';
import type { CircleMemberSummary } from '@/lib/togetherTypes';

export function CircleBlock({peer, blocked=false, changed}: {
  peer: string; blocked?: boolean; changed: () => void
}) {
  const es = useLanguage().language === 'es';
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function apply() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    try {
      const res = await supabase.rpc('set_circle_block', {p_peer:peer, p_block:!blocked});
      if (res.error || res.data !== !blocked) throw Error();
      setConfirm(false);
      changed();
    } catch { setError(true); }
    finally { setBusy(false); lock.current = false; }
  }
  const label = blocked ? (es ? 'Desbloquear en Círculos' : 'Unblock in Circles') :
    (es ? 'Bloquear en Círculos' : 'Block in Circles');
  return <div className="my-3 text-sm">
    {!confirm ? <button type="button" className="btn-ghost" onClick={()=>setConfirm(true)}>{label}</button> :
      <div className="space-y-2">
        <p>{blocked ? (es ? 'Podrás volver a ver publicaciones compartidas.' : 'Shared posts may become visible again.') :
          (es ? 'Se ocultarán las publicaciones entre ustedes y se impedirán mensajes de ánimo. Se conservan los miembros y sus funciones. Denuncia el contenido primero si deseas que lo revisemos.' :
          'This hides each other’s Circle posts and stops encouragement messages. Membership and roles stay the same. Report the post first if you want it reviewed.')}</p>
        <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void apply()}>{es?'Confirmar':'Confirm'} · {label}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={()=>{setConfirm(false);setError(false)}}>{es?'Cancelar':'Cancel'}</button>
        {error && <p role="alert">{es?'No se confirmó el cambio. Vuelve a cargar.':'Change unconfirmed. Reload to check.'}</p>}
      </div>}
  </div>;
}

export function CircleSafety({members,refresh}:{members: CircleMemberSummary[];refresh:()=>void}) {
  const es = useLanguage().language === 'es';
  const [version,setVersion]=useState(0);
  const [blocks,setBlocks]=useState<string[]|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let current=true;
    void (async()=>{
      try {
        const {data,error}=await supabase.rpc('my_circle_blocks');
        if(error || !Array.isArray(data))throw Error();
        if(current)setBlocks(data);
      } catch {if(current)setFailed(true)}
    })();
    return ()=>{current=false};
  },[version]);
  function reload(){setBlocks(null);setFailed(false);setVersion(v=>v+1)}
  return <details className="premium-card p-4 mb-4"><summary>{es?'Gestionar bloqueos':'Manage Circle blocks'}</summary>
    {failed && <button type="button" onClick={reload}>{es?'Reintentar':'Retry loading blocks'}</button>}
    {!blocks && !failed && <p role="status">{es?'Cargando…':'Loading…'}</p>}
    {blocks && members.filter(m=>!m.is_current_user).map(m=>
      <div key={m.member_profile_id} className="mt-4 border-t pt-2">
        <p>{m.member_display_name?.trim() || 'SOLAPATH'} · {m.member_role}</p>
              <CommunityReportAction surface="together" kind="profiles" itemId={m.member_profile_id} />
        <CircleBlock peer={m.member_profile_id} blocked={blocks.includes(m.member_profile_id)} changed={()=>{reload();refresh()}}/>
      </div>)}
  </details>;
}
