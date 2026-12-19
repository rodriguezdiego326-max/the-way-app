import { useRef, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { ExternalLink } from 'lucide-react';

// No session, purchase lookup or form input is needed to open these pages.
const pages = {
  subscriptions: 'https://apps.apple.com/account/subscriptions',
  billing: 'https://support.apple.com/billing',
  support: 'https://solapath.app/support',
} as const;

// Mount a fresh fallback for each failed link. A delayed clipboard result
// from a previous request cannot change a later link's status.
function HelpAddress({ url, es }: { url: string; es: boolean }) {
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'manual'>('ready');
  const active = useRef(false);

  async function copyAddress() {
    if (active.current) return;
    active.current = true;
    setStatus('copying');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        window.navigator.clipboard.writeText(url),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('clipboard_timeout')), 4000);
        }),
      ]);
      setStatus('copied');
    } catch {
      setStatus('manual');
    } finally {
      clearTimeout(timer);
      active.current = false;
    }
  }

  return (
    <div className="mt-2 text-sm text-ivory-200">
      <p role="alert" className="break-words">
        {es ? 'Si el enlace no se abrió, copia esta dirección en Safari.' : 'If the link didn’t open, copy this address into Safari.'}
        {' '}<span className="select-text">{url}</span>
      </p>
      <button type="button" className="min-h-11 text-gold-200 underline" onClick={copyAddress} disabled={status === 'copying'}>
        {es ? 'Copiar dirección' : 'Copy address'}
      </button>
      <p role="status" aria-live="polite">
        {status === 'copied' && (es ? 'Dirección copiada.' : 'Address copied.')}
        {status === 'manual' && (es ? 'Mantén presionada la dirección para copiarla.' : 'Touch and hold the address to copy it.')}
      </p>
    </div>
  );
}

export default function SignedOutSubscriptionHelp({ es }: { es: boolean }) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState<keyof typeof pages | null>(null);

  const busy = useRef(false);

  async function open(page: keyof typeof pages) {
    if (busy.current) return;
    busy.current = true;
    setOpening(true);
    setFailed(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A stalled plugin must not leave every help option disabled.
      // A late completion cannot dismiss a newer failure or open a retry.
      await Promise.race([
        Browser.open({ url: pages[page] }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('open_timeout')), 12000);
        }),
      ]);
    } catch {
      setFailed(page);
    } finally {
      clearTimeout(timer);
      busy.current = false;
      setOpening(false);
    }
  }

  const link = (page: keyof typeof pages, en: string, spanish: string) => (
    <button type="button" disabled={opening} onClick={() => void open(page)}
      className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-gold-200 underline underline-offset-4 disabled:opacity-50">
      {es ? spanish : en}
      <ExternalLink aria-hidden="true" size={15} />
    </button>
  );

  return (
    <details className="mt-4 rounded-2xl border border-ink-600/40 bg-ink-800/60 px-4 text-left text-sm text-ivory-200">
      <summary className="cursor-pointer py-3 font-medium">
        {es ? 'Ayuda con mi suscripción de Apple' : 'Help with my Apple subscription'}
      </summary>
      <div className="pb-3 leading-relaxed">
        <p>{es
          ? 'Puedes revisar los cobros o detener la renovación con Apple aunque no puedas entrar a SOLAPATH. Eliminar tu cuenta no cancela la suscripción.'
          : 'You can check charges or stop renewal with Apple even if you can’t sign in to SOLAPATH. Deleting your account does not cancel your subscription.'}</p>
        {link('subscriptions', 'Manage Apple subscriptions', 'Administrar suscripciones de Apple')}
        {link('billing', 'Get help with an Apple charge', 'Obtener ayuda con un cobro de Apple')}
        <p className="mt-2">{es
          ? 'Si conservas tu cuenta original de SOLAPATH, inicia sesión en ella. En Membresía, usa Verificar recibos y luego Restaurar compras si hace falta y está disponible. Si eliminaste la cuenta, usar el mismo correo en otra cuenta no transfiere la compra. Evita volver a comprar el plan.'
          : 'Sign in to your original SOLAPATH account if you still have it. In Membership, try Check receipts first, then Restore purchases if needed and available. If you deleted it, opening a new account with the same email won’t transfer your purchase. Avoid buying the plan again.'}</p>
        <p className="mt-2">{es
          ? 'Si se pausó el acceso familiar, comprueba la elegibilidad de ambos adultos. Después de retirar una aprobación, hay que aceptar una nueva invitación. Nunca compartas contraseñas ni códigos de verificación.'
          : 'If Family access paused, check both adults’ eligibility. After either adult withdraws approval, sharing requires a new invitation and acceptance. Never share passwords or verification codes.'}</p>
        {link('support', 'SOLAPATH support', 'Soporte de SOLAPATH')}
        {failed && <HelpAddress key={failed} url={pages[failed]} es={es} />}
      </div>
    </details>
  );
}
