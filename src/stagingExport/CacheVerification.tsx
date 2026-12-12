import { useEffect, useSyncExternalStore } from 'react';
import { cacheCheck as check, initializeCacheCheck as initialize } from './cacheCheckRuntime';
export default function CacheVerification({ es, onLock }: { es: boolean; onLock: (locked: boolean) => void }) {
  const state = useSyncExternalStore(check.subscribe, check.snapshot);
  const text = (en: string, spanish: string) => es ? spanish : en;
  useEffect(() => { void initialize().catch(() => check.unavailable()); }, []);
  useEffect(() => { onLock(state.busy || !['ready', 'unsupported'].includes(state.phase)); }, [state.busy, state.phase, onLock]);
  if (state.phase === 'unsupported') return null;
  const messages = {
    loading: text('Checking availability…', 'Comprobando disponibilidad…'),
    ready: text('Use this check while signed out. It creates harmless test files and checks that temporary files are removed.', 'Usa esta prueba sin iniciar sesión. Crea archivos de prueba y comprueba que se eliminen los archivos temporales.'),
    armed_foreground: text('Go to your iPhone Home Screen, then return to this app without closing it.', 'Ve a la pantalla de inicio del iPhone y vuelve a esta app sin cerrarla.'),
    foreground_pass: text('Resume check passed. Prepare the restart check next.', 'La prueba al volver pasó. Ahora prepara la prueba de reinicio.'),
    armed_relaunch: text('Close this app from the iPhone app switcher, then reopen it.', 'Cierra esta app desde el selector de apps del iPhone y vuelve a abrirla.'),
    complete: text('Both checks passed. Save the report, then finish the check.', 'Ambas pruebas pasaron. Guarda el informe y luego termina la prueba.'),
    failed: text('The check could not be verified. Reset it and try again. If it fails again, report the result.', 'No se pudo verificar la prueba. Restablécela e inténtalo de nuevo. Si vuelve a fallar, informa del resultado.'),
  };
  return <section className="mt-8 border border-slate-600 rounded p-4 space-y-3" aria-label={text('Temporary file check', 'Prueba de archivos temporales')}>
    <h2 className="font-bold">{text('Temporary file check', 'Prueba de archivos temporales')}</h2>
    <p role="status">{state.busy ? text('Please wait…', 'Espera…') : messages[state.phase]}</p>
    {state.phase === 'ready' && <button className="bg-blue-700 p-3" disabled={state.busy} onClick={() => void check.arm('foreground')}>{text('Prepare resume check', 'Preparar prueba al volver')}</button>}
    {state.phase === 'foreground_pass' && <button className="bg-blue-700 p-3" disabled={state.busy} onClick={() => void check.arm('relaunch')}>{text('Prepare restart check', 'Preparar prueba de reinicio')}</button>}
    {state.phase === 'complete' && <button className="bg-blue-700 p-3" disabled={state.busy} onClick={() => void check.save()}>{text('Save check report', 'Guardar informe')}</button>}
    {!['ready', 'loading'].includes(state.phase) && <button className="p-3 underline" disabled={state.busy} onClick={() => void check.reset().then(initialize).catch(() => check.unavailable())}>{state.phase === 'complete' ? text('Finish check', 'Terminar prueba') : text('Reset check', 'Restablecer prueba')}</button>}
  </section>;
}
