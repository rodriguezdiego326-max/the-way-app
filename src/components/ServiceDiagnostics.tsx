import { useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle, Info, RefreshCw, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { readDiagnostics, type Diagnostics, type Reachability } from '@/lib/serviceDiagnostics';
import { validateAttribution, validateQuote } from '@/lib/libraryEngine';

type Props = { view: 'system' | 'intelligence'; onBack: () => void };
type State = 'loading' | 'unavailable' | 'signed_out' | Diagnostics;

export default function ServiceDiagnostics({ view, onBack }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const t = (en: string, spanish: string) => es ? spanish : en;
  const [state, setState] = useState<State>('loading');
  const [revision, setRevision] = useState(0);
  const system = view === 'system';
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      controller.abort();
      setState('unavailable');
    }, 10000);
    const stop = () => {
      clearTimeout(timer);
      controller.abort();
    };
    setState('loading');
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        stop();
        setState('signed_out');
      }
    });
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (signal.aborted) return;
        if (error || !data.session?.access_token) { setState('signed_out'); return; }
        const token = data.session.access_token;
        const report = await readDiagnostics(token, signal, system);
        if (signal.aborted) return;
        const current = await supabase.auth.getSession();
        if (!signal.aborted) setState(!current.error && current.data.session?.access_token === token ? report : 'signed_out');
      } catch {
        if (!signal.aborted) setState('unavailable');
      } finally { clearTimeout(timer); }
    })();
    return () => { stop(); listener.subscription.unsubscribe(); };
  }, [revision, system]);

  const title = system ? t('System health', 'Estado del sistema') : t('Intelligence status', 'Estado de la IA');
  const unknown = t('Unavailable', 'Sin datos disponibles');
  const unchecked = t('Not checked', 'Sin comprobar');
  const live = (value: Reachability) => value === 'responded' ? t('Responded', 'Respondió')
    : value === 'unavailable' ? unknown : unchecked;
  const report = typeof state === 'object' ? state : null;
  const usage = report?.usage;
  const localAttribution = !validateAttribution('Sample', 'Fixture', []).valid;
  const localQuote = !validateQuote('Absent phrase', 'Sample paragraph').valid
    && validateQuote('Sample', 'Sample paragraph').valid;
  const local = (passed: boolean) => passed ? t('Passed', 'Correcto') : t('Failed', 'Falló');
  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top">
        <button className="btn-ghost" aria-label={t('Close', 'Cerrar')} onClick={onBack}><X size={20} /></button>
        <h1 className="ui-label">{title}</h1>
        <button className="btn-ghost" aria-label={t('Refresh', 'Actualizar')} disabled={state === 'loading'}
          onClick={() => setRevision(n => n + 1)}><RefreshCw size={18} /></button>
      </header>
      <main className="px-6 mt-6 space-y-5" aria-live="polite">
        <div className="flex items-start gap-3">
          <Activity size={20} className="text-gold-300 shrink-0" />
          <p className="text-ivory-400 text-sm">{t('These checks do not generate an AI answer.', 'Estas comprobaciones no generan una respuesta de IA.')}</p>
        </div>
        {state === 'loading' && <p role="status">{t('Checking services…', 'Comprobando servicios…')}</p>}
        {state === 'signed_out' && <p role="status">{t('Check your session and refresh.', 'Revisa tu sesión y actualiza.')}</p>}
        {state === 'unavailable' && <p role="alert">{t('Could not finish the checks. Refresh to try again.', 'No se completaron las comprobaciones. Actualiza para volver a intentarlo.')}</p>}
        {report && <>
          <section className="premium-card px-4 divide-y divide-ink-700/30">
            <Row name={t('App environment', 'Entorno de la app')} value={import.meta.env.MODE} />
            <Row name={t('Database', 'Base de datos')} value={live(report.db)} status={report.db} />
            <Row name="Ask SOLAPATH" value={live(report.service)} status={report.service} />
            <Row name={t('AI provider connection', 'Conexión con el proveedor de IA')} value={unchecked} />
            <Row name={t('File storage', 'Almacenamiento de archivos')} value={unchecked} />
            <Row name={t('Visible verified sources', 'Fuentes verificadas visibles')} value={report.sources === null ? unknown : String(report.sources)} />
          </section>
          <section className="premium-card p-4">
            <h2 className="ui-label mb-2">{t('Recent provider attempts', 'Intentos recientes del proveedor')}</h2>
            {!usage || !usage.totalRequests
              ? <p className="text-sm text-ivory-400">{usage ? t('No visible records', 'No hay registros visibles') : unknown}</p>
              : <>
                <Row name={t('Visible attempts', 'Intentos visibles')} value={String(usage.totalRequests)} />
                <Row name={t('Failed', 'Fallidos')} value={usage.failureRate === null ? unknown : (usage.failureRate * 100).toFixed(1) + '%'} />
                <Row name={t('Average response time', 'Tiempo de respuesta promedio')}
                  value={usage.avgLatency === null ? unknown : Math.round(usage.avgLatency) + ' ms (' + usage.latencySamples + ')'} />
              </>}
            <p className="text-xs text-ivory-500 mt-2">{t('Up to 500 visible records. Past activity cannot confirm a live connection.', 'Hasta 500 registros visibles. La actividad anterior no confirma una conexión en vivo.')}</p>
          </section>
          {!system && <section className="premium-card p-4">
            <h2 className="ui-label">{t('Local checks', 'Comprobaciones locales')}</h2>
            <Row name={t('Unsupported attribution blocked', 'Atribución sin fuente bloqueada')} value={local(localAttribution)} />
            <Row name={t('Exact quotation match', 'Coincidencia de cita exacta')} value={local(localQuote)} />
            <Row name={t('Answer format and safety', 'Formato y seguridad de la respuesta')} value={unchecked} />
          </section>}
          <section className="premium-card p-4">
            <h2 className="ui-label mb-2">{t('System versions', 'Versiones del sistema')}</h2>
            {report.builds?.length ? report.builds.map((b,i) => <Row key={i} name={b.name.replace(/_/g,' ')} value={b.version} />)
              : <p className="text-sm text-ivory-400">{report.builds ? t('No visible records','No hay registros visibles') : unknown}</p>}
          </section>
          {system && <section className="premium-card p-4">
            <h2 className="ui-label mb-2">{t('Recent audit events', 'Eventos de auditoría recientes')}</h2>
            {report.events?.length ? report.events.map((a,i) => <Row key={i} name={a.action.replace(/_/g,' ')}
              value={new Date(a.created_at).toLocaleDateString(es ? 'es' : 'en')} />)
              : <p className="text-sm text-ivory-400">{report.events ? t('No visible records','No hay registros visibles') : unknown}</p>}
          </section>}
        </>}
      </main>
    </div>
  );
}

function Row({ name, value, status }: { name: string; value: string; status?: Reachability }) {
  return <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
    <span className="text-ivory-400 min-w-0 break-words">{name}</span>
    <span className="text-ivory-100 text-right min-w-0 break-words">{value}</span>
    {status === 'responded' && <CheckCircle size={14} className="text-sage-400 shrink-0" />}
    {status === 'unavailable' && <AlertCircle size={14} className="text-clay-400 shrink-0" />}
    {status === 'not_checked' && <Info size={14} className="text-ivory-400 shrink-0" />}
  </div>;
}
