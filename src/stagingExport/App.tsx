import { useState } from 'react';
import { supabase, config } from './client';
import { emailFor, LABELS } from './transport';
import { useLanguage } from '@/lib/i18n';
import PrivacyCenterScreen from '@/screens/PrivacyCenterScreen';
import { cleanupDataExportCache } from '@/lib/dataExportFile';
import { exportAccountDataWithEmailHistory } from '@/lib/dataExportEmailHistory';
import type { Profile } from '@/lib/types';
import CacheVerification from './CacheVerification';
import { cacheCheckLocked } from './cacheCheckRuntime';

export default function ExportCandidate() {
  const { language, setLanguage } = useLanguage();
  const [label, setLabel] = useState<typeof LABELS[number]>('A');
  const [password, setPassword] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const [cacheLocked, setCacheLocked] = useState(true);
  const es = language === 'es';
  const leave = async () => {
    setProfile(null); setBusy(true); setError(false);
    try { const result = await supabase.auth.signOut({ scope: 'local' }); if (result.error) throw new Error(); await cleanupDataExportCache(); }
    catch { setError(true); } finally { setBusy(false); }
  };
  const signIn = async () => {
    if (cacheLocked || cacheCheckLocked()) return;
    setBusy(true); setError(false); const entered = password; setPassword('');
    try {
      await cleanupDataExportCache();
      const result = await supabase.auth.signInWithPassword({ email: emailFor(label), password: entered });
      if (result.error) throw new Error();
      const user = await supabase.auth.getUser(); if (user.error || user.data.user?.id !== config.actorIds[label]) throw new Error();
      const rows = await supabase.from('profiles').select('*', { count: 'exact' }).eq('id', config.actorIds[label]).order('id', { ascending: true }).range(0, 249);
      if (rows.error || rows.count !== 1 || rows.data?.length !== 1 || rows.data[0].id !== config.actorIds[label]) throw new Error();
      setProfile(rows.data[0] as Profile);
    } catch { setError(true); await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-slate-950 text-white p-5">
    <h1 className="text-xl font-bold">SOLAPATH Staging — {es ? 'Exportación' : 'Export'}</h1>
    <p>{es ? 'Solo cuentas de prueba. No es una versión de producción.' : 'Test accounts only. This is not a production release.'}</p>
    <button className="p-3 underline" onClick={() => setLanguage(es ? 'en' : 'es')}>{es ? 'English' : 'Español'}</button>
    {error && <p role="alert">{es ? 'No se pudo completar la acción. Cierra y vuelve a abrir esta app de prueba.' : 'The action could not be completed. Close and reopen this test app.'}</p>}
    {profile && <p>{es ? 'La exportación incluye tu historial de notificaciones, facturación y uso, tus registros de comunidad y tu participación en el hogar actual. También incluye tus propias acciones de invitación fuera de tu hogar actual que siguen vinculadas a tu cuenta. También incluye tus preferencias de comunicación guardadas y las fechas conservadas de tu inscripción de correo y prueba de cancelación de suscripción. Incluye también los identificadores de trabajos completados cuya limpieza de audio sigue pendiente en este dispositivo.' : 'Your export includes notification, billing and usage history, your community records and participation in your current household. It also includes your own invitation actions outside your current household that remain linked to your account. It also includes your saved communication preferences and retained email enrollment and unsubscribe-test dates. It also lists completed job IDs awaiting audio cleanup on this device.'}</p>}
    {profile ? <PrivacyCenterScreen profile={profile} exportOnly exportCollector={exportAccountDataWithEmailHistory} onBack={() => void leave()} /> : <form onSubmit={e => { e.preventDefault(); void signIn(); }} className="grid gap-4 max-w-md">
      <label>{es ? 'Cuenta de prueba' : 'Test account'}<select disabled={busy} value={label} onChange={e => setLabel(e.target.value as typeof label)} className="text-black p-2 m-2">{LABELS.map(a => <option key={a}>{a}</option>)}</select></label>
      <label>{es ? 'Contraseña' : 'Password'}<input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} minLength={20} maxLength={256} disabled={busy} required className="text-black p-2 block w-full" /></label>
      <button type="submit" disabled={busy || cacheLocked} className="bg-blue-700 p-3">{busy ? (es ? 'Espera…' : 'Please wait…') : (es ? 'Entrar' : 'Sign in')}</button>
    </form>}
    {!profile && !busy && <CacheVerification es={es} onLock={setCacheLocked} />}
  </main>;
}
