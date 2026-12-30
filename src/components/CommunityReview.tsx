import { useRef, useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

type Item = {id:string;surface:string;description:string|null;conflict:boolean;created_at:string;status:'new'|'reviewed';actionable:boolean;can_restrict:boolean;urgent:boolean;item_kind:string|null;title:string|null;post_body:string|null;related_scripture:string|null};
type Cursor = Pick<Item,'id'|'created_at'>;
type Decision = 'review'|'closed'|'removed'|'removed_restricted';
export default function CommunityReview() {
  const es = useLanguage().language === 'es';
  const [rows,setRows]=useState<Item[]|null>(null);
  const [health,setHealth]=useState<{last_check:string|null;urgent:number;overdue:number;backup:boolean}|null>(null);
  const [after,setAfter]=useState<Cursor|null>(null);
  const [more,setMore]=useState(false);
  const [choice,setChoice]=useState<{id:string;action:Decision}|null>(null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const lock=useRef(false);
  const generation=useRef(0);
  useEffect(()=>{
    const clear=()=>{generation.current++;setRows(null);setHealth(null);setChoice(null);setAfter(null);setMore(false)};
    document.addEventListener('visibilitychange',clear);
    const {data}=supabase.auth.onAuthStateChange(clear);
    return ()=>{data.subscription.unsubscribe();document.removeEventListener('visibilitychange',clear)};
  },[]);
  const actions: Record<Decision,string>={
    review:es?'Marcar como revisada':'Mark reviewed',
    closed:es?'Cerrar sin eliminar':'Close without removal',
    removed:es?'Eliminar publicación':'Remove post',
    removed_restricted:es?'Eliminar y restringir al autor':'Remove and restrict author'
  };
  async function load(decision?:{id:string;action:Decision},cursor:Cursor|null=decision?after:null,checked=false) {
    if(lock.current)return;
    const version=++generation.current;
    lock.current=true;setBusy(true);setFailed(false);setChoice(null);setRows(null);setHealth(null);
    try{
      if(checked){
        const result=await supabase.rpc('record_safety_check');
        if(result.error || typeof result.data!=='string')throw Error();
      }
      if(decision){
        const {data,error}=await supabase.rpc('owner_review_community_report',{p_id:decision.id,p_action:decision.action});
        if(error||data!==(decision.action==='review'?'reviewed':'resolved'))throw Error();
      }
      if(version!==generation.current)return;
      const {data,error}=await supabase.rpc('owner_community_page',{
        p_after_at:cursor?.created_at??null,p_after_id:cursor?.id??null
      });
      if(error||!Array.isArray(data?.items)||typeof data.more!=='boolean')throw Error();
      if(version!==generation.current)return;
      setHealth({last_check:data.last_check, urgent:data.urgent, overdue:data.overdue, backup:data.backup});
      setAfter(cursor);setRows(data.items);setMore(data.more);
    }catch{if(version===generation.current)setFailed(true)}
    finally{lock.current=false;setBusy(false)}
  }
  return <section className="premium-card p-4 space-y-3 my-4">
    <button className="btn-secondary" type="button" disabled={busy} onClick={()=>void load()}>{es?'Revisar denuncias':'Review reports'}</button>
    {failed && <p role="alert">{es?'Verifica el segundo factor y vuelve a consultar antes de actuar.':'Check MFA and reload before taking further action.'}</p>}
    {rows && <button type="button" className="btn-ghost" onClick={()=>{setRows(null);setHealth(null);setChoice(null);setAfter(null);setMore(false)}}>{es?'Ocultar':'Hide queue'}</button>}
    {rows && health && <div className="text-sm space-y-2">
      <p>{es?'Prioritarias':'Priority'} · {health.urgent} · {es?'Abiertas por 24 h o más':'Open 24h or longer'} · {health.overdue}</p>
      {!health.backup && <p role="status">{es?'Sin suplente activo. Escala los conflictos sin abrir el contenido.':'No active backup. Escalate conflicts without opening the content.'}</p>}
      <p>{es?'Última comprobación manual':'Last manual check'} · {health.last_check?new Date(health.last_check).toLocaleString():(es?'Sin registro':'None recorded')}</p>
      <button type="button" className="btn-ghost" disabled={busy} onClick={()=>void load(undefined,null,true)}>
        {es?'Confirmo que revisé la cola, Recibidos y Spam':'I checked the queue, Inbox and Spam'}
      </button>
    </div>}
    {rows && after && <button type="button" className="btn-ghost" onClick={()=>void load()}>{es?'Volver al inicio':'Back to first page'}</button>}
    {rows && after && !rows.length && <p role="status">{es?'Fin de esta página. Consulta la primera página para ver las denuncias anteriores.':'End of this page. Check the first page for earlier reports.'}</p>}
    {!after && rows?.length===0 && <p role="status">{es?'Sin denuncias pendientes':'No pending reports'}</p>}
    {rows?.map(r=><article key={r.id} className="border-t pt-3 space-y-3 break-words">
      <p>{r.urgent && <strong>{es?'Urgente · ':'Urgent · '}</strong>}{r.surface} {r.item_kind?.replace(/_/g,' ')} · {new Date(r.created_at).toLocaleString()} · {es?(r.status==='new'?'Nueva':'Revisada'):r.status}</p>
      <p className="text-xs break-all">{r.id}</p><p>{r.description}</p>
      {r.actionable && <blockquote className="border-l pl-3"><p>{r.title}</p><p>{r.post_body}</p><p>{r.related_scripture}</p></blockquote>}
      {r.conflict ? <p role="status">{es?'Se requiere una revisión independiente. Contacta al responsable alternativo con la referencia.':'Independent review required. Give the alternate reviewer the reference.'}</p> : choice?.id===r.id ? <div>
        {r.item_kind && ['profiles','family_profiles','family_members','church_groups','circles','church_profiles'].includes(r.item_kind) && choice.action!=='closed' &&
          <p>{es?'Esto sustituye definitivamente el nombre o los detalles compartidos. Se conserva la cuenta.':'This permanently clears the reported label or listing details. The account remains.'}</p>}
        <p>{es?'Confirma la decisión. Al retirar contenido, deja de estar visible.':'Confirm this decision. Removing content takes it out of view.'}</p>
        <button className="btn-secondary" type="button" onClick={()=>void load(choice)}>{es?'Confirmar':'Confirm'} · {actions[choice.action]}</button>
        <button className="btn-ghost" type="button" onClick={()=>setChoice(null)}>{es?'Cancelar':'Cancel'}</button>
      </div> : (r.status==='new'?['review'] as const:r.actionable && !r.can_restrict?['closed','removed'] as const:r.actionable?['closed','removed','removed_restricted'] as const:['closed'] as const).map(action=>
        <button type="button" key={action} className="btn-ghost block" onClick={()=>action==='review'?void load({id:r.id,action}):setChoice({id:r.id,action})}>{actions[action]}</button>)}
    </article>)}
    {rows && more && rows.length>0 && <button type="button" className="btn-secondary" onClick={()=>{
      const {id,created_at}=rows[rows.length-1];
      void load(undefined,{id,created_at});
    }}>{es?'Siguientes denuncias':'Next reports'}</button>}
  </section>;
}
