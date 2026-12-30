import WriterBlock from './WriterBlock';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

export type ReportSurface = 'together' | 'church' | 'family' | 'general';

// Keep submitted reports separate from ordinary feedback and private app history.
export default function CommunityReportAction({ surface, prayerId, kind, itemId }: { surface: ReportSurface; prayerId?: string; kind?: string; itemId?: string }) {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [blockResult,setBlockResult]=useState('');
  const [urgent,setUrgent] = useState(false);
  const [independent,setIndependent] = useState(false);
  const target = prayerId ?? itemId;
  const label = kind && ['profiles','family_profiles','family_members','church_groups','circles','church_profiles'].includes(kind);
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const attempted = useRef<{ id: string; description: string } | null>(null);

  const generation = useRef(0);
  useEffect(() => {
    const {data} = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
        generation.current++;
        attempted.current = null; setUrgent(false); setIndependent(false); setBlockResult('');
        setOpen(false); setDescription(''); setReceipt(null); setFailed(false);
      }
    });
    function invalidate(){generation.current++}
    return () => {invalidate(); data.subscription.unsubscribe()};
  }, []);

  function reset() {
    if (inFlight.current) return;
    attempted.current = null; setUrgent(false); setIndependent(false); setBlockResult('');
    setDescription('');
    setReceipt(null);
    setFailed(false);
    setOpen(false);
  }

  async function blockOnly(){
    if(inFlight.current || !itemId || !kind)return;
    inFlight.current=true;setBusy(true);
    const version=generation.current;
    try{
      const result=await supabase.rpc('block_shared_writer',{p_kind:kind,p_item:itemId});
      if(result.error||typeof result.data!=='string')throw Error();
      if(version===generation.current)setBlockResult(result.data.slice(0,8));
    }catch{if(version===generation.current)setBlockResult('failed')}
    finally{inFlight.current=false;setBusy(false)}
  }

  async function submit() {
    if (inFlight.current || receipt) return;
    const version = generation.current;
    const body = description.trim();
    if (!body || body.length > 2000) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      // Same draft, same request ID if the user explicitly retries after a lost response.
      // No automatic retry; no auth tokens or private app records are attached.
      if (!attempted.current) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const s = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        const id = [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
        attempted.current = { id, description: body };
      }
      const { data, error } = await supabase.rpc('report_shared_item', {
        p_request_id: attempted.current.id, p_kind: prayerId ? 'shared_prayers' : kind ?? surface,
        p_item: target ?? null, p_description: attempted.current.description,
        p_independent: independent, p_urgent: urgent,
      });
      if (version !== generation.current) return;
      if (error || typeof data !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data)) {
        setFailed(true);
        return;
      }
      setReceipt(data);
    } catch {
      if (version === generation.current) setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className={target ? 'my-2 text-sm' : 'premium-card p-4 my-3'}>
      <button type="button" className="btn-ghost text-left w-full" aria-expanded={open} disabled={busy}
        onClick={() => { if (!inFlight.current) { if (open) reset(); else setOpen(true); } }}>
        {label ? tr('Report shared name or listing · Block','Denunciar nombre o ficha compartida · Bloquear') : itemId ? tr('Report or block','Denunciar o bloquear') : tr('Report inappropriate content or abuse', 'Denunciar contenido inapropiado o abuso')}
      </button>
      {(!itemId || open) && <p className="text-sm text-ivory-300 break-words">
        {tr('Safety and support', 'Seguridad y soporte')} · <a href="mailto:solapath.team@gmail.com" className="underline">solapath.team@gmail.com</a>
      </p>}
      {open && (
        <div className="space-y-3 mt-2">
          {blockResult && blockResult!=='failed' ? <p role="status">
            {tr('Blocked without a report. Reopen the list to refresh. Manage this block under You with reference', 'Bloqueo sin denuncia. Abre de nuevo la lista. Gestiona el bloqueo en Tu perfil con la referencia')} {blockResult}
          </p> : receipt ? (
            <><p role="status" className="text-sm text-sage-300">
              {tr('Report received. Reference:', 'Denuncia recibida. Referencia:')} {receipt}
            </p>{target && <WriterBlock id={receipt}/>}</>
          ) : (
            <>
              {itemId && !attempted.current && <>
                <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void blockOnly()}>{tr('Block author without reporting','Bloquear al autor sin denunciar')}</button>
                <p className="text-xs">{tr('Report first if you want review. Blocking hides shared posts from a verified author. Group and household access stays the same.', 'Denuncia primero si deseas una revisión. El bloqueo oculta publicaciones de un autor verificado. El acceso al grupo y al hogar se mantiene.')}</p>
                {blockResult==='failed' && <p role="alert">{tr('Could not confirm an author block. Check blocked accounts under You or contact support.','No se pudo confirmar el bloqueo. Consulta tus bloqueos o contacta a soporte.')}</p>}
              </>}
              <p className="text-ivory-400 text-sm">
                {tr('Describe the content or conduct and where you saw it. Include only details needed to investigate. Do not include passwords, private prayers, or unrelated personal information.',
                    'Describe el contenido o la conducta y dónde ocurrió. Incluye solo los datos necesarios para investigar. No incluyas contraseñas, oraciones privadas ni información personal ajena al caso.')}
              </p>
              {label && <p className="text-sm">{tr('A reviewer can see the shared name or public listing. Include only the necessary details.', 'El revisor puede ver el nombre compartido o la ficha pública. Incluye solo lo necesario.')}</p>}
              {target && !label && <p className="text-sm">{tr('A moderator can view this shared post. No private notes are attached.', 'Un moderador puede ver esta publicación compartida. No se adjuntan notas privadas.')}</p>}
              <label className="block text-sm text-ivory-300">
                {tr('Report details', 'Detalles de la denuncia')}
                <textarea className="input-field min-h-[100px] mt-1" value={description}
                  maxLength={2000} disabled={busy || attempted.current !== null}
                  onChange={event => setDescription(event.target.value)} />
              </label>
              <label className="block text-sm"><input type="checkbox" checked={independent} disabled={busy || !!attempted.current} onChange={e=>setIndependent(e.target.checked)} /> {tr('Involves the owner or staff. Request independent review.', 'Involucra al propietario o al personal. Solicitar revisión independiente.')}</label>
              <label className="block text-sm"><input type="checkbox" checked={urgent} disabled={busy || !!attempted.current} onChange={e=>setUrgent(e.target.checked)} /> {tr('Urgent safety concern', 'Riesgo urgente para la seguridad')}</label>
              <p className="text-xs">{tr('Review is not immediate. If someone is in immediate danger, contact local emergency services.', 'La revisión no es inmediata. En caso de peligro inmediato, llama a los servicios de emergencia locales.')}</p>
              {failed && <p role="alert" className="text-sm text-clay-300">
                {tr('Delivery was not confirmed. You may retry this same report or contact support. No automatic retry.',
                    'No se confirmó la entrega. Puedes reintentar la misma denuncia o contactar a soporte. No hay reintentos automáticos.')}
              </p>}
              <button type="button" className="btn-primary w-full" onClick={() => void submit()}
                disabled={busy || !description.trim()}>
                {busy ? tr('Sending…', 'Enviando…') : failed ? tr('Retry report', 'Reintentar denuncia') : tr('Submit report', 'Enviar denuncia')}
              </button>
            </>
          )}
          <p className="text-xs text-ivory-400">
            {tr('Support:', 'Soporte:')} <a className="underline" href="https://solapath.app/support" target="_blank" rel="noreferrer">solapath.app/support</a>
          </p>
          <button type="button" className="btn-ghost w-full" disabled={busy} onClick={reset}>
            {receipt ? tr('Done', 'Listo') : tr('Close', 'Cerrar')}
          </button>
        </div>
      )}
    </section>
  );
}
