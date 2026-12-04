import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

type TestStatus = { in_app_test_enabled: boolean; external_delivery_enabled: false; bulk_enabled: false };
type TestItem = { id: string; draft_id: string; draft_revision: number; language: 'en' | 'es'; title: string; body: string; created_at: string };
type Props = { draft: { id: string; revision: number; channel: string } | null; blocked: boolean };

function validStatus(data: unknown): data is TestStatus {
  if (!data || typeof data !== 'object') return false;
  const row = data as Record<string, unknown>;
  return typeof row.in_app_test_enabled === 'boolean' && row.external_delivery_enabled === false && row.bulk_enabled === false;
}

export default function AdminCommunicationTestPanel({ draft, blocked }: Props) {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [status, setStatus] = useState<TestStatus | null>(null);
  const [history, setHistory] = useState<TestItem[]>([]);
  const [testLanguage, setTestLanguage] = useState<'en' | 'es'>(language);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<'created' | 'already_created' | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [s, h] = await Promise.all([supabase.rpc('communication_test_status'), supabase.rpc('communication_test_history')]);
        if (s.error || h.error || !validStatus(s.data) || !Array.isArray(h.data)) throw new Error('load failed');
        if (active) { setStatus(s.data); setHistory(h.data as TestItem[]); setFailed(false); }
      } catch { if (active) { setStatus(null); setFailed(true); } }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [reload]);

  async function perform(kind: 'enable' | 'pause' | 'test') {
    if (lock.current || loading || failed || !status || (blocked && kind !== 'pause')) return;
    if (kind === 'test' && (!draft || draft.channel !== 'in_app' || !draft.revision || !confirmed || !status.in_app_test_enabled)) return;
    lock.current = true;
    setBusy(true);
    setResult(null);
    setConfirmed(false);
    try {
      if (kind === 'test' && draft) {
        const { data, error } = await supabase.rpc('communication_test_create', {
          p_draft_id: draft.id, p_revision: draft.revision, p_language: testLanguage, p_confirm: true,
        });
        if (error || !data || data.scope !== 'owner_only' || data.external_sent !== 0 || !['created','already_created'].includes(data.status)) throw new Error('test failed');
        setResult(data.status as 'created' | 'already_created');
        const h = await supabase.rpc('communication_test_history');
        if (h.error || !Array.isArray(h.data)) throw new Error('history failed');
        setHistory(h.data as TestItem[]);
      } else {
        const { data, error } = await supabase.rpc('communication_test_set_enabled', { p_enabled: kind === 'enable' });
        if (error || !validStatus(data)) throw new Error('status failed');
        setStatus(data);
      }
    } catch {
      setStatus(null);
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const canTest = Boolean(draft && draft.revision > 0 && draft.channel === 'in_app' && status?.in_app_test_enabled && !blocked && !busy && !loading && !failed);
  return <section className="premium-card p-4 space-y-4">
    <div className="flex items-center gap-2"><ShieldCheck size={20} className="text-gold-400 shrink-0" /><h3 className="font-serif text-lg text-ivory-100">{tr('Private test inbox', 'Bandeja privada de pruebas')}</h3></div>
    <p className="text-ivory-400 text-xs leading-relaxed">{tr('Only the verified owner can create or view these in-app test records. No other account receives them. External owner-only tests use separate controls; bulk delivery remains locked.', 'Solo el propietario verificado puede crear o ver estas pruebas en la aplicación. Ninguna otra cuenta las recibe. Las pruebas externas del propietario usan controles separados; el envío masivo sigue bloqueado.')}</p>
    {loading && <p role="status" className="text-ivory-400 text-sm">{tr('Loading test status…', 'Cargando estado de pruebas…')}</p>}
    {failed && <div role="alert"><p className="text-red-400 text-xs">{tr('Could not confirm the test state. Reload before retrying.', 'No se pudo confirmar el estado de las pruebas. Recarga antes de reintentar.')}</p><button className="btn-secondary w-full mt-2" disabled={busy} onClick={() => { setLoading(true); setFailed(false); setReload(n => n+1); }}>{tr('Reload', 'Recargar')}</button></div>}
    {status && <>
      <p className="text-ivory-200 text-sm" role="status">{status.in_app_test_enabled ? tr('Private tests enabled', 'Pruebas privadas habilitadas') : tr('Private tests paused', 'Pruebas privadas en pausa')}</p>
      <button type="button" className="btn-secondary w-full disabled:opacity-50" disabled={busy || (blocked && !status.in_app_test_enabled)} onClick={() => void perform(status.in_app_test_enabled ? 'pause' : 'enable')}>
        {status.in_app_test_enabled ? tr('Pause private tests', 'Pausar pruebas privadas') : tr('Enable private tests', 'Habilitar pruebas privadas')}
      </button>
      <p className="text-ivory-500 text-xs">{tr('Select and save an in-app announcement draft before creating a test. One record per saved revision and language.', 'Selecciona y guarda un borrador de anuncio en la aplicación antes de crear una prueba. Un registro por revisión guardada e idioma.')}</p>
      <label className="block text-ivory-200 text-sm">{tr('Test language', 'Idioma de prueba')}
        <select disabled={!canTest} value={testLanguage} onChange={e => { setTestLanguage(e.target.value as 'en' | 'es'); setConfirmed(false); setResult(null); }} className="w-full mt-2 rounded-xl border border-ink-700 bg-ink-900 p-3 text-ivory-100">
          <option value="en">{tr('English', 'Inglés')}</option><option value="es">{tr('Spanish', 'Español')}</option>
        </select>
      </label>
      <label className="flex items-start gap-3 text-ivory-300 text-sm"><input type="checkbox" className="mt-1" disabled={!canTest} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{tr('Create a private test for my owner account only.', 'Crear una prueba privada solo para mi cuenta de propietario.')}</label>
      <button type="button" disabled={!canTest || !confirmed} className="btn-primary w-full disabled:opacity-50" onClick={() => void perform('test')}>{tr('Create private test', 'Crear prueba privada')}</button>
      {result && <p role="status" className="text-ivory-300 text-sm">{result === 'created' ? tr('Private test created. Nothing was sent externally.', 'Prueba privada creada. No se envió nada externamente.') : tr('This revision and language already have a test. No duplicate created.', 'Esta revisión e idioma ya tienen una prueba. No se creó un duplicado.')}</p>}
      <p className="ui-label">{tr('Private test history', 'Historial de pruebas privadas')}</p>
      {!history.length && <p className="text-ivory-500 text-sm">{tr('No private tests yet.', 'Aún no hay pruebas privadas.')}</p>}
      {history.map(item => <article key={item.id} className="rounded-xl bg-ink-900 p-3 break-words">
        <p className="text-ivory-500 text-xs">{item.language.toUpperCase()} · {tr('Revision', 'Revisión')} {item.draft_revision} · {tr('Private test', 'Prueba privada')}</p>
        <p className="text-ivory-100 font-medium mt-2">{item.title}</p><p className="text-ivory-300 whitespace-pre-wrap text-sm mt-1">{item.body}</p>
      </article>)}
    </>}
  </section>;
}
