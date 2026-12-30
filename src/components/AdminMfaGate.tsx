import { useEffect, useState, type ReactNode } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getAppAdminRole } from '@/lib/appAdminEngine';
import { useLanguage } from '@/lib/i18n';

type FactorChoice = { id: string; label: string };
type Gate =
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'challenge'; factors: FactorChoice[] }
  | { kind: 'no_factor' }
  | { kind: 'denied' }
  | { kind: 'error' };

interface Props {
  currentProfileId: string;
  safetyOnly?: boolean;
  onBack: () => void;
  children: ReactNode;
}

// Keep privileged content unmounted until the current session belongs to
// the expected administrator and has reached AAL2. The database remains
// the authorization boundary; this component provides the step-up flow.
export default function AdminMfaGate({ currentProfileId, onBack, children, safetyOnly=false }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const tr = (en: string, spanish: string) => es ? spanish : en;
  const [gate, setGate] = useState<Gate>({ kind: 'checking' });
  const [revision, setRevision] = useState(0);
  const [factorId, setFactorId] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;
      // Do not await Supabase auth methods inside the auth callback.
      setGate({ kind: 'checking' });
      setCode('');
      setFailed(false);
      setRevision(v => v + 1);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const publish = (next: Gate) => { if (!cancelled) setGate(next); };
    const check = async () => {
      try {
        const session = await supabase.auth.getSession();
        if (session.error) throw session.error;
        if (session.data.session?.user.id !== currentProfileId) {
          publish({ kind: 'denied' }); return;
        }
        const role = safetyOnly
          ? ((await supabase.rpc('is_safety_reviewer')).data === true ? 'SAFETY' : null)
          : await getAppAdminRole();
        if (role !== 'SAFETY' && role !== 'APP_OWNER' && role !== 'APP_ADMIN') {
          publish({ kind: 'denied' }); return;
        }
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assurance.error) throw assurance.error;
        if (assurance.data.currentLevel === 'aal2') {
          publish({ kind: 'ready' }); return;
        }
        const response = await supabase.auth.mfa.listFactors();
        if (response.error) throw response.error;
        const factors = response.data.totp
          .filter(factor => factor.status === 'verified')
          .map(factor => ({ id: factor.id, label: factor.friendly_name || '' }));
        if (cancelled) return;
        setFactorId(factors[0]?.id ?? '');
        publish(factors.length ? { kind: 'challenge', factors } : { kind: 'no_factor' });
      } catch {
        publish({ kind: 'error' });
      }
    };
    void check();
    return () => { cancelled = true; };
  }, [currentProfileId, revision, safetyOnly]);

  async function verify() {
    if (busy || gate.kind !== 'challenge' || !gate.factors.some(f => f.id === factorId) || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setFailed(false);
    try {
      const session = await supabase.auth.getSession();
      if (session.error || session.data.session?.user.id !== currentProfileId) throw new Error('session_changed');
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (result.error) throw result.error;
      setGate({ kind: 'checking' });
      setRevision(v => v + 1);
    } catch {
      setFailed(true);
    } finally {
      setCode('');
      setBusy(false);
    }
  }

  if (gate.kind === 'ready') return <>{children}</>;

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button type="button" onClick={onBack} className="btn-ghost" aria-label={tr('Close', 'Cerrar')}><X size={20} /></button>
        <p className="ui-label">{tr('Administrative security', 'Seguridad administrativa')}</p>
        <div className="w-8" />
      </header>
      <main className="flex-1 min-h-0 overflow-y-auto nav-safe-padding px-6 py-6">
        <section className="premium-card p-5 space-y-4">
          <ShieldCheck size={28} className="text-gold-300" />
          <h1 className="font-serif text-xl text-ivory-50">{tr('Verify your identity', 'Verifica tu identidad')}</h1>
          {gate.kind === 'checking' && <p role="status" className="text-ivory-400 text-sm">{tr('Checking your secure session…', 'Comprobando tu sesión segura…')}</p>}
          {gate.kind === 'denied' && <p role="alert" className="text-ivory-400 text-sm">{tr('This account does not have app administration access.', 'Esta cuenta no tiene acceso de administración de la aplicación.')}</p>}
          {gate.kind === 'no_factor' && <p role="alert" className="text-ivory-400 text-sm">{tr('A verified authenticator is required. Set up an authenticator through the existing account security process before returning here.', 'Se requiere un autenticador verificado. Configura un autenticador mediante el proceso de seguridad de tu cuenta antes de regresar aquí.')}</p>}
          {gate.kind === 'error' && <p role="alert" className="text-ivory-400 text-sm">{tr('Could not verify your session. Please try again.', 'No se pudo verificar tu sesión. Inténtalo de nuevo.')}</p>}
          {gate.kind === 'challenge' && (
            <form className="space-y-3" onSubmit={e => { e.preventDefault(); void verify(); }}>
              <p className="text-ivory-400 text-sm">{tr('Enter the six-digit code from your authenticator app.', 'Ingresa el código de seis dígitos de tu aplicación de autenticación.')}</p>
              {gate.factors.length > 1 && (
                <label className="block text-ivory-300 text-sm">
                  {tr('Authenticator', 'Autenticador')}
                  <select className="input-field w-full" value={factorId} disabled={busy} onChange={e => setFactorId(e.target.value)}>
                    {gate.factors.map((f, i) => <option key={f.id} value={f.id}>{f.label || tr('Authenticator', 'Autenticador') + ' ' + (i + 1)}</option>)}
                  </select>
                </label>
              )}
              <label className="block text-ivory-300 text-sm">
                {tr('Verification code', 'Código de verificación')}
                <input className="input-field w-full" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={busy} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              </label>
              {failed && <p role="alert" className="text-error text-sm">{tr('Verification failed. Check the current code and try again.', 'La verificación falló. Comprueba el código actual e inténtalo de nuevo.')}</p>}
              <button type="submit" className="btn-primary w-full" disabled={busy || !factorId || !/^\d{6}$/.test(code)}>{busy ? tr('Verifying…', 'Verificando…') : tr('Verify', 'Verificar')}</button>
            </form>
          )}
          {(gate.kind === 'error' || gate.kind === 'no_factor' || gate.kind === 'denied') && <button type="button" className="btn-secondary w-full" onClick={() => { setGate({ kind: 'checking' }); setRevision(v => v + 1); }}>{tr('Check again', 'Comprobar de nuevo')}</button>}
        </section>
      </main>
    </div>
  );
}
