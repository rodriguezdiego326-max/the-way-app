import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/customerSandboxSession';
import { familyRefundSubmitted, canRequestFamilyRefund, requestFamilyRefund, sandboxRenewalStatus, watchSandboxTransactions, sandboxStatus, sandboxAction, sandboxProducts, sandboxStepNotice, type SandboxStatus } from '../lib/customerSandbox';
import type { AppleProduct } from '../lib/appleSubscriptions';

export default function CustomerSandboxMembership({onBack,es}:{onBack:()=>void;es:boolean}) {
  const t=(en:string,spanish:string)=>es?spanish:en;
  const [status,setStatus]=useState<SandboxStatus|null>(null);
  const [products,setProducts]=useState<AppleProduct[]>([]);
  const [attempt,reload]=useState<{check:boolean;endedAt?:number}>({check:true});
  const manual=useRef(false);
  const checkRenewal=useCallback((endedAt?:number)=>{
    if(manual.current || document.visibilityState==='hidden')return;
    setStatus(null);
    setNotice('');
    reload({check:true,endedAt});
  },[]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    const reset=()=>{setStatus(null);setProducts([]);setNotice('');checkRenewal();};
    const {data}=supabase.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED') reset();
    });
    const visible=()=>{if(document.visibilityState==='visible')reset();};
    const stop=watchSandboxTransactions(checkRenewal);
    document.addEventListener('visibilitychange',visible);
    return ()=>{stop();data.subscription.unsubscribe();document.removeEventListener('visibilitychange',visible);};
  },[checkRenewal]);
  useEffect(()=>{
    let active=true;
    setLoading(true);setStatus(null);setProducts([]);
    const current=()=>active && !manual.current && document.visibilityState!=='hidden';
    void (attempt.check?sandboxRenewalStatus(current):sandboxStatus()).then(s=>{if(active)setStatus(s);}).catch(()=>{}).finally(()=>{if(active)setLoading(false);});
    void sandboxProducts().then(rows=>{if(active)setProducts(rows);}).catch(()=>{});
    return ()=>{active=false;};
  },[attempt]);
  useEffect(()=>{
    if(!status?.expiresAt)return;
    const delay=Math.min(2147483000,Math.max(250,Date.parse(status.expiresAt)-Date.parse(status.evaluatedAt)+100));
    const endedAt=import.meta.env.VITE_CUSTOMER_FAMILY_TEST==='363' &&
      status.sandboxPlan==='family' && !status.checkoutEnabled && !familyRefundSubmitted(status)
      ? Date.parse(status.expiresAt) : undefined;
    const timer=setTimeout(()=>checkRenewal(endedAt),delay);
    return ()=>clearTimeout(timer);
  },[status,checkRenewal]);
  // At expiry Apple can still be delivering the server notice. Keep Free
  // until a fresh status confirms another period. No StoreKit action here.
  useEffect(()=>{
    const end=attempt.endedAt;
    if(end===undefined || busy || loading || status?.sandboxPlan!=='free' || status.checkoutEnabled)return;
    let evaluated=Date.parse(status.evaluatedAt);
    if(evaluated<end || evaluated-end>=90000)return;
    const delays=[3000,12000,45000];
    let live=true, index=0;
    const current=()=>live && !manual.current && document.visibilityState==='visible';
    const check=async()=>{
      if(!current())return;
      try{
        const next=await sandboxStatus();
        if(!current() || Date.parse(next.evaluatedAt)<evaluated)return;
        evaluated=Date.parse(next.evaluatedAt);
        if(next.sandboxPlan!=='free' || next.checkoutEnabled){
          setStatus(next);
          return;
        }
        if(index<delays.length && evaluated-end+delays[index]<90000){
          timer=setTimeout(check,delays[index++]);
        }
      }catch{
        if(current())setStatus(null);
      }
    };
    let timer=setTimeout(check,delays[index++]);
    return ()=>{live=false;clearTimeout(timer);};
  },[attempt,busy,loading,status]);
  const pending=familyRefundSubmitted(status);
  const poll=useRef({period:'',remaining:0});
  // Recheck only server status. Never ask StoreKit to present another sheet,
  // replay a receipt, or infer a refund from an empty list of entitlements.
  useEffect(()=>{
    if(!pending || !status?.expiresAt || status.checkoutEnabled || busy || loading)return;
    if(poll.current.period!==status.expiresAt)poll.current={period:status.expiresAt,remaining:20};
    if(poll.current.remaining<=0 || Date.parse(status.expiresAt)-Date.parse(status.evaluatedAt)<=30000)return;
    let live=true;
    const current=()=>live && !manual.current && document.visibilityState==='visible';
    const timer=setTimeout(async()=>{
      if(!current())return;
      poll.current.remaining--;
      try{
        const next=await sandboxStatus();
        if(current())setStatus(next);
      }catch{
        if(current())setStatus(null);
      }
    },30000);
    return ()=>{live=false;clearTimeout(timer);};
  },[pending,status,busy,loading,attempt]);
  async function refund(){
    if(manual.current || busy || loading || !canRequestFamilyRefund(status))return;
    manual.current=true;
    setBusy(true);setNotice('');
    try{
      const result=await requestFamilyRefund(status);
      if(result==='cancelled')setNotice(t('Refund request canceled.','Solicitud de reembolso cancelada.'));
    }catch{
      setNotice(t('Refund request unconfirmed. Reload status before continuing.',
        'No se pudo confirmar la solicitud. Actualiza el estado antes de continuar.'));
    }finally{manual.current=false;setBusy(false);reload({check:false});}
  }
  async function run(action:'restore'|'refresh'|'buy',id?:string){
    manual.current=true;
    setBusy(true);setNotice('');
    try{
      const result=await sandboxAction(action,id);
      setNotice(result==='pending'?t('Pending Apple approval.','Pendiente de aprobación de Apple.'):
        result==='cancelled'?t('Cancelled.','Cancelado.'):
        result==='empty'&&action==='restore'?t('Apple sync completed. No eligible Sandbox transactions found for this account.',
          'Sincronización con Apple completada. No se encontraron transacciones de prueba válidas para esta cuenta.'):
        result==='empty'?t('No eligible Sandbox transactions found for this account.','No se encontraron transacciones de prueba válidas para esta cuenta.'):
        t('Receipt recorded. Check the current test plan below.','Recibo registrado. Consulta el plan de prueba actual.'));
    }catch(e){
      setNotice(e instanceof Error && e.message==='paused'?t('New purchases are paused.','Las compras nuevas están en pausa.'):
        sandboxStepNotice(e,es) ??
        (action==='restore'?t('Restore incomplete. Your paid access is unchanged.','Restauración incompleta. Tu acceso de pago no cambia.'):
        action==='refresh'?t('Receipt verification incomplete. Your paid access is unchanged.','Verificación de recibos incompleta. Tu acceso de pago no cambia.'):
        t('Unable to confirm. Retry verification before buying again.','No se pudo confirmar. Reintenta la verificación antes de volver a comprar.')));
    }finally{manual.current=false;setBusy(false);reload({check:false});}
  }
  return <main className="space-y-4 p-5 text-ivory-100">
    <button className="btn-secondary" onClick={onBack}>{t('Sign out','Cerrar sesión')}</button>
    <h1 className="font-serif text-3xl">{t('Membership · Apple Sandbox','Membresía · Apple Sandbox')}</h1>
    <p>{t('Internal test only. Your paid access stays unchanged.','Solo para pruebas internas. Tu acceso de pago no cambia.')}</p>
    <p role="status">{notice}</p>
    {pending&&<p role="status">{t('Sandbox refund requested. Family is still active. No need to submit again.',
      'Se solicitó el reembolso de prueba. El plan Familia sigue activo. No vuelvas a enviar la solicitud.')}</p>}
    <section className="premium-card p-5 space-y-3">
      <h2>{status?t('Test plan','Plan de prueba')+' · '+(status.sandboxPlan==='family'?t('Family','Familia'):
        status.sandboxPlan==='personal_plus'?'Personal Plus':t('Free','Gratis')):
        loading?t('Checking…','Verificando…'):t('Test account unavailable.','Cuenta de prueba no disponible.')}</h2>
      {status&&!status.checkoutEnabled&&<p>{t('New purchases are paused. Restore is available.','Compras nuevas en pausa. Puedes restaurar tus compras.')}</p>}
      <button className="btn-secondary" disabled={busy||loading} onClick={()=>reload({check:false})}>{t('Reload status','Actualizar estado')}</button>
      {status&&<>
        <button className="btn-secondary" disabled={busy} onClick={()=>void run('refresh')}>{t('Verify receipts','Verificar recibos')}</button>
        <button className="btn-secondary" disabled={busy} onClick={()=>void run('restore')}>{t('Restore Sandbox purchases','Restaurar compras de prueba')}</button>
        {canRequestFamilyRefund(status)&&<button className="btn-secondary" disabled={busy||loading}
          onClick={()=>void refund()}>{t('Request Sandbox refund','Solicitar reembolso de prueba')}</button>}
      </>}
    </section>
    {status&&products.map(p=><button className="btn-secondary w-full" key={p.id} disabled={busy||!status.checkoutEnabled}
      onClick={()=>void run('buy',p.id)}>{t('Test','Probar')} · {p.id.includes('.family.')?t('Family','Familia'):'Personal Plus'} · {p.price} {p.id.endsWith('.annual')?t('per year','al año'):t('per month','al mes')}</button>)}
  </main>;
}
