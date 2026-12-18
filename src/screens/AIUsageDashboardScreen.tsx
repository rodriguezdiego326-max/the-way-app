import { useState, useEffect } from 'react';
import { X, BarChart3, DollarSign, Zap, AlertCircle, Clock, Cpu } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { getUsageDetails } from '@/lib/serviceDiagnostics';

interface Props {
  onBack: () => void;
}

export default function AIUsageDashboardScreen({ onBack }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const t = (en: string, spanish: string) => es ? spanish : en;
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getUsageDetails>>>(null);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const amount = (cost: number | null) => cost === null ? '—' : '$' + cost.toFixed(4);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const stop = () => { controller.abort(); setStats(null); setLoading(false); };
    const timer = setTimeout(stop, 10000);
    setStats(null);
    setLoading(true);
    const { data: listener } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN' || event === 'USER_UPDATED') stop();
    });
    void (async () => {
      try {
        const before = await supabase.auth.getSession();
        const token = before.data.session?.access_token;
        if (signal.aborted || before.error || !token) return;
        const result = await getUsageDetails(signal);
        if (signal.aborted) return;
        const after = await supabase.auth.getSession();
        if (!signal.aborted && !after.error && after.data.session?.access_token === token) setStats(result);
      } catch {
        if (!signal.aborted) setStats(null);
      } finally {
        clearTimeout(timer);
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => { clearTimeout(timer); controller.abort(); listener.subscription.unsubscribe(); };
  }, [revision]);

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button aria-label={t('Close','Cerrar')} onClick={onBack} className="btn-ghost"><X size={20} /></button>
        <p className="ui-label">{t('AI usage','Uso de IA')}</p><span className="w-10" />
      </header>
      <div className="flex-1 overflow-y-auto px-6 mt-4">
        <div className="animate-fade-in-up">
          <div className="flex items-start gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
              <BarChart3 size={18} className="text-gold-300" />
            </div>
            <div>
              <h2 className="font-serif text-2xl text-ivory-50">{t('AI usage','Uso de IA')}</h2>
              <p className="text-ivory-500 text-sm mt-1 leading-relaxed">{t('Up to 500 recent attempts visible to this account.', 'Hasta 500 intentos recientes visibles para esta cuenta.')}</p>
            </div>
          </div>

          {loading && <p role="status">{t('Loading usage…','Cargando datos…')}</p>}
          {!loading && !stats && <div role="alert">
            <p>{t('Usage is unavailable.','Datos de uso no disponibles.')}</p>
            <button className="btn-ghost" onClick={() => refresh(n => n+1)}>{t('Try again','Reintentar')}</button>
          </div>}
          {!loading && stats?.totalRequests === 0 && <p>{t('No visible records','No hay registros visibles')}</p>}

          {!loading && stats && stats.totalRequests > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <StatCard icon={Zap} label={t('Visible attempts','Intentos visibles')} value={String(stats.totalRequests)} />
                <StatCard icon={DollarSign} label={t('Estimated cost','Costo estimado')} value={amount(stats.totalCost)} />
                <StatCard icon={AlertCircle} label={t('Failure rate','Tasa de fallos')} value={stats.failureRate === null ? '—' : `${(stats.failureRate * 100).toFixed(1)}%`} alert={(stats.failureRate ?? 0) > 0.1} />
                <StatCard icon={Clock} label={t('Average time','Tiempo promedio')} value={stats.avgLatency === null ? '—' : `${stats.avgLatency.toFixed(0)} ms (${stats.latencySamples})`} />
                <StatCard icon={Cpu} label={t('Input tokens','Tokens de entrada')} value={stats.totalInputTokens?.toLocaleString(es ? 'es' : 'en') ?? '—'} />
                <StatCard icon={Cpu} label={t('Output tokens','Tokens de salida')} value={stats.totalOutputTokens?.toLocaleString(es ? 'es' : 'en') ?? '—'} />
              </div>

              {stats.byModel.length > 0 && (
                <div className="premium-card p-4">
                  <p className="ui-label mb-3">{t('By model','Por modelo')}</p>
                  <div className="space-y-2">
                    {stats.byModel.map(m => (
                      <div key={m.model} className="flex items-center justify-between text-xs">
                        <span className="text-ivory-300 font-mono">{m.model}</span>
                        <div className="flex gap-3">
                          <span className="text-ivory-500">{m.count} {t('attempts','intentos')}</span>
                          <span className="text-ivory-400">{amount(m.cost)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {stats.recent.length > 0 && (
                <div className="premium-card p-4">
                  <p className="ui-label mb-3">{t('Recent attempts', 'Intentos recientes')}</p>
                  <div className="space-y-1">
                    {stats.recent.map((r,i) => (
                      <div key={i} className="flex items-center justify-between text-xs py-1">
                        <span className="text-ivory-400">{r.model}</span>
                        <div className="flex gap-3">
                          <span className={r.success ? 'text-sage-400' : 'text-error'}>{r.success ? 'OK' : t('Failed','Falló')}</span>
                          <span className="text-ivory-600">{r.time ? new Date(r.time).toLocaleDateString(es ? 'es' : 'en') : '—'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-ivory-600 text-xs leading-relaxed px-1">{t('A dash means the measurement is incomplete. Times show the sample size in parentheses. Estimates are not invoices.', 'Un guion indica datos incompletos. Los tiempos incluyen el tamaño de la muestra entre paréntesis. Las estimaciones no son facturas.')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, alert }: { icon: typeof Zap; label: string; value: string; alert?: boolean }) {
  return (
    <div className={`premium-card p-3 ${alert ? 'border-error/20' : ''}`}>
      <Icon size={14} className={alert ? 'text-error' : 'text-ivory-400'} />
      <p className={`text-lg font-serif mt-2 ${alert ? 'text-error' : 'text-ivory-100'}`}>{value}</p>
      <p className="text-ivory-600 text-xs">{label}</p>
    </div>
  );
}
