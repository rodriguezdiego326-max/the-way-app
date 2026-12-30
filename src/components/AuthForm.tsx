import { useState, useRef, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { beginSignInLanguage, cancelSignInLanguage } from '@/lib/signInLanguage';
import { vibrate } from '@/lib/utils';
import { Mail, Lock, ArrowRight } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useLanguage } from '@/lib/i18n';
import { entryOutcome, entryError } from '@/lib/authEntryOutcome';

interface AuthFormProps {
  onAuthed: () => void;
  initialMode?: 'signin' | 'signup';
}

export default function AuthForm({ onAuthed, initialMode = 'signin' }: AuthFormProps) {
  const test11 = import.meta.env.VITE_TEST11_SYNTHETIC === '1';
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const [confirmation, setConfirmation] = useState(false);
  const submitting = useRef(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nativeKeyboardHeight, setNativeKeyboardHeight] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handles: Array<() => void> = [];

    (async () => {
      try {
        const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
        await Keyboard.setResizeMode({ mode: KeyboardResize.None });

        const willShow = await Keyboard.addListener('keyboardWillShow', (info: { keyboardHeight: number }) => {
          setNativeKeyboardHeight(info.keyboardHeight);
          setTimeout(() => {
            const active = document.activeElement;
            if (active && active.tagName === 'INPUT') {
              (active as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 100);
        });
        const willHide = await Keyboard.addListener('keyboardWillHide', () => {
          setNativeKeyboardHeight(0);
        });

        handles.push(() => willShow.remove());
        handles.push(() => willHide.remove());
      } catch (e) {
        console.warn('[AuthForm] native keyboard setup failed', e);
      }
    })();

    return () => {
      handles.forEach((h) => h());
      (async () => {
        try {
          const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
          await Keyboard.setResizeMode({ mode: KeyboardResize.Body });
        } catch {
          // ignore
        }
      })();
      setNativeKeyboardHeight(0);
    };
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const active = document.activeElement;
      if (active && active.tagName === 'INPUT') {
        (active as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    vv.addEventListener('resize', handler);
    return () => { vv.removeEventListener('resize', handler); };
  }, []);

  function focusPassword() {
    passwordRef.current?.focus();
  }

  function submitForm() {
    if (submitting.current || loading || !email.trim() || !password.trim()) return;
    if (test11 && (mode!=='signin' || !/^[a-z0-9._-]+@test11\.invalid$/i.test(email.trim()))) {
      setError(tr('Use a disposable Test 11 sign-in only.', 'Utiliza solo una cuenta de prueba desechable.'));
      return;
    }
    submitting.current = true;
    const languageAttempt = beginSignInLanguage(email);
    setConfirmation(false);
    setLoading(true);
    setError(null);
    vibrate(8);

    supabase.auth[mode === 'signin' ? 'signInWithPassword' : 'signUp']({
      email: email.trim(),
      password,
    }).then(({ data, error: err }) => {
      if (err) {
        cancelSignInLanguage(languageAttempt);
        setError(entryError(err.code, language));
        return;
      }
      const outcome = entryOutcome(mode, Boolean(data.session));
      if (outcome === 'authenticated') {
        onAuthed();
        return;
      }
      cancelSignInLanguage(languageAttempt);
      if (outcome === 'confirmation') {
        // Do not assert an email was sent or disclose whether an account exists.
        // The user can sign in after confirming, or sign in to an existing account.
        setConfirmation(true);
        setMode('signin');
        setPassword('');
      } else {
        setError(entryError(undefined, language));
      }
    }).catch(() => {
      cancelSignInLanguage(languageAttempt);
      setError(entryError(undefined, language));
    }).finally(() => {
      submitting.current = false;
      setLoading(false);
    });
  }

  return (
    <div
      ref={scrollRef}
      className="flex flex-col gap-4 overflow-y-auto"
      style={{ maxHeight: 'calc(100vh - 200px)', paddingBottom: nativeKeyboardHeight > 0 ? `${nativeKeyboardHeight + 24}px` : '0px' }}
    >
      {test11 && <p role="status">{tr('Test 11 · Synthetic data only. Never enter your regular password.', 'Prueba 11 · Solo datos de prueba. Nunca ingreses tu contraseña habitual.')}</p>}
      <form onSubmit={(e) => { e.preventDefault(); submitForm(); }} className="flex flex-col gap-4">
        <div className="flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-ink-800/60 border border-ink-600/40 focus-within:border-gold-500/50 transition-all">
          <Mail size={16} className="text-ivory-500 shrink-0" />
          <input
            ref={emailRef}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label={tr('Email','Correo electrónico')}
            placeholder={tr('Email','Correo electrónico')}
            className="flex-1 bg-transparent text-ivory-100 placeholder:text-ivory-600 focus:outline-none text-sm"
            autoComplete="email"
            enterKeyHint="next"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusPassword(); } }}
          />
        </div>
        <div className="flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-ink-800/60 border border-ink-600/40 focus-within:border-gold-500/50 transition-all">
          <Lock size={16} className="text-ivory-500 shrink-0" />
          <input
            ref={passwordRef}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label={tr('Password','Contraseña')}
            placeholder={tr('Password','Contraseña')}
            className="flex-1 bg-transparent text-ivory-100 placeholder:text-ivory-600 focus:outline-none text-sm"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            enterKeyHint="go"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitForm(); } }}
          />
        </div>

        {error && <p role="alert" className="text-error text-xs px-1">{error}</p>}
        {confirmation && <div role="status" className="premium-card p-3 space-y-2">
          <p className="text-ivory-100 text-sm font-medium">{tr('Check your email before continuing','Revisa tu correo antes de continuar')}</p>
          <p className="text-ivory-400 text-xs">{tr('If confirmation is required, follow the email link, then return here and sign in. Check your spam folder if needed. If you already have an account, sign in instead.','Si se requiere confirmación, sigue el enlace del correo y luego vuelve aquí e inicia sesión. Revisa la carpeta de correo no deseado si es necesario. Si ya tienes una cuenta, inicia sesión.')}</p>
        </div>}

        <button
          type="submit"
          disabled={loading || !email.trim() || !password.trim()}
          className="btn-primary w-full disabled:opacity-40"
        >
          {loading ? tr('Please wait…','Espera…') : mode === 'signin' ? tr('Sign In','Iniciar sesión') : tr('Create Account','Crear cuenta')}
          {!loading && <ArrowRight size={16} />}
        </button>
      </form>

      {!test11 && <button
        type="button"
        disabled={loading}
        onClick={() => { if (submitting.current) return; setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); setConfirmation(false); }}
        className="text-ivory-500 text-sm hover:text-gold-300 transition-colors text-center"
      >
        {mode === 'signin' ? tr("Don't have an account? Sign up",'¿No tienes cuenta? Regístrate') : tr('Already have an account? Sign in','¿Ya tienes cuenta? Inicia sesión')}
      </button>}
    </div>
  );
}
