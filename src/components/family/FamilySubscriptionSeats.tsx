import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import type { FamilyAdultSummary } from '@/lib/familyAccountEngine';
import { listCustomerFamilySeats, loadCustomerBillingStatus, manageCustomerFamilySeat, type CustomerFamilySeat } from '@/lib/customerAppleSubscriptions';

export default function FamilySubscriptionSeats({familyId,accountId,adults,isOwner}:{familyId:string;accountId:string;adults:FamilyAdultSummary[];isOwner:boolean}) {
  const {language}=useLanguage();
  const es=language==='es';
  const [enabled,setEnabled]=useState(false);
  const [paidFamily,setPaidFamily]=useState(false);
  const [rows,setRows]=useState<CustomerFamilySeat[]>([]);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState<'none'|'success'|'denied'|'unavailable'>('none');
  const reload=useCallback(async()=>{
    const status=await loadCustomerBillingStatus();
    if(!status.enabled){setEnabled(false);setRows([]);return;}
    setEnabled(true);setPaidFamily(status.plan==='family');
    try{setRows((await listCustomerFamilySeats()).filter(r=>r.family_id===familyId));}
    catch{setRows([]);setNotice('unavailable');}
  },[familyId]);
  useEffect(()=>{let current=true;setEnabled(false);setRows([]);setNotice('none');
    void (async()=>{
      const status=await loadCustomerBillingStatus();
      if(!current||!status.enabled)return;
      setEnabled(true);setPaidFamily(status.plan==='family');
      try{const list=await listCustomerFamilySeats();if(current)setRows(list.filter(r=>r.family_id===familyId));}
      catch{if(current)setNotice('unavailable');}
    })();
    return()=>{current=false;};
  },[familyId,accountId]);
  if(!enabled)return null;
  const ownSeat=rows.find(r=>r.purchaser_id===accountId);
  const name=(id:string)=>adults.find(a=>a.profile_id===id)?.display_name|| (es?'Miembro de SOLAPATH':'SOLAPATH member');
  async function action(value:Parameters<typeof manageCustomerFamilySeat>[0]){
    if(busy)return;
    setBusy(true);setNotice('none');
    try{setNotice(await manageCustomerFamilySeat(value)?'success':'denied');await reload();}
    catch{setNotice('unavailable');}
    finally{setBusy(false);}
  }
  return <section className="premium-card p-4 space-y-3">
    <p className="ui-label">{es?'Acceso de suscripción familiar':'Family subscription access'}</p>
    <p className="text-xs text-ivory-400">{es?'La plaza adicional es para un adulto elegible de esta familia. No cambia los permisos de la familia.':'The additional seat is for one eligible adult in this household. It does not change family permissions.'}</p>
    {rows.map(r=><div key={r.invitation_id} className="border-b border-ink-700 py-2 space-y-2">
      <p className="text-sm text-ivory-200">{name(r.recipient_id)} — {r.state==='pending'?(es?'Invitación pendiente':'Invitation pending'):(es?'Plaza aceptada':'Seat accepted')}</p>
      {r.state==='pending'&&r.recipient_id===accountId&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void action({action:'family_accept',invitationId:r.invitation_id})}>{es?'Aceptar plaza':'Accept seat'}</button>}
      <button type="button" className="btn-ghost" disabled={busy} onClick={()=>void action({action:'family_revoke',invitationId:r.invitation_id})}>{es?'Cancelar plaza':'Cancel seat'}</button>
    </div>)}
    {isOwner&&paidFamily&&!ownSeat&&adults.filter(a=>a.family_role==='ADULT'&&a.profile_id!==accountId).map(a=><button key={a.profile_id} type="button" className="btn-secondary" disabled={busy} onClick={()=>void action({action:'family_invite',familyId,recipientId:a.profile_id})}>{es?'Invitar a':'Invite'} {name(a.profile_id)}</button>)}
    {notice!=='none'&&<p role="status" className="text-sm text-ivory-300">{notice==='success'?(es?'Solicitud confirmada.':'Request confirmed.'):notice==='denied'?(es?'No se pudo confirmar la elegibilidad o la disponibilidad de la plaza.':'Seat eligibility or availability could not be confirmed.'):(es?'No se pudo consultar la suscripción. Inténtalo de nuevo.':'Subscription service unavailable. Please retry.')}</p>}
    <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={()=>void reload()}>{es?'Actualizar plazas':'Refresh seats'}</button>
  </section>;
}
