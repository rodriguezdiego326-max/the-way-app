import { useRef, useState } from 'react';
import { AlertCircle, Trash2, X } from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { vibrate } from '@/lib/utils';
import type { AppLanguage } from '@/lib/i18n';
import { deleteAccount, finishDeletedSession, type DeleteAccountFailureStep } from '@/lib/productionEngine';

interface Props {
  userId: string;
  accountEmail?: string;
  language: AppLanguage;
  onBack: () => void;
}

// Deletion can leave a valid sign-in without a profile. The setup and privacy
// entry points share the same warnings and require a new explicit confirmation.
export default function AccountDeletionScreen({ userId, accountEmail, language, onBack }: Props) {
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const confirmWord = es ? 'ELIMINAR' : 'DELETE';
  const [supportLinkError, setSupportLinkError] = useState(false);
  const openSupport = async () => {
    setSupportLinkError(false);
    try { await Browser.open({ url: 'https://solapath.app/support' }); }
    catch { setSupportLinkError(true); }
  };
  const [subscriptionLinkError, setSubscriptionLinkError] = useState(false);
  const openSubscriptions = async () => {
    setSubscriptionLinkError(false);
    try { await Browser.open({ url: 'https://apps.apple.com/account/subscriptions' }); }
    catch { setSubscriptionLinkError(true); }
  };
  const [deleteStep, setDeleteStep] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState<DeleteAccountFailureStep | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [serverDone, setServerDone] = useState(false);
  const busy = useRef(false);
  const messages: Record<DeleteAccountFailureStep, string> = {
    session: text('We could not verify this account. Check your sign-in and try again.',
      'No pudimos verificar esta cuenta. Revisa tu sesión e inténtalo de nuevo.'),
    device: text('We could not finish removing your recordings from this device. Finish any active recording or sharing, sign in to the same account, and confirm again. Your server account was not deleted by this attempt.',
      'No pudimos terminar de eliminar tus grabaciones de este dispositivo. Finaliza cualquier grabación o envío activo, inicia sesión en la misma cuenta y vuelve a confirmar. Este intento no eliminó tu cuenta del servidor.'),
    data: text('We could not finish removing your data. Please try again.',
      'No pudimos terminar de eliminar tus datos. Inténtalo de nuevo.'),
    auth: text('Your profile was removed. Confirm again to finish deleting your sign-in. If you reopen the app, choose Account options on the first setup screen.',
      'Se eliminó tu perfil. Vuelve a confirmar para terminar de eliminar tu acceso. Si vuelves a abrir la aplicación, elige Opciones de cuenta en la primera pantalla de configuración.'),
    in_progress: text('Another deletion request is already in progress. Check the device where you started it. If you cannot confirm the result, wait two minutes before trying again.',
      'Ya hay una solicitud de eliminación en curso. Revisa el dispositivo donde la iniciaste. Si no puedes confirmar el resultado, espera dos minutos antes de volver a intentarlo.'),
    unknown: text('We could not confirm that deletion finished. Check your connection before trying again. If the problem continues, contact support.',
      'No pudimos confirmar si se eliminó tu cuenta. Revisa tu conexión antes de volver a intentarlo. Si el problema continúa, contacta con soporte.'),
  };

  const handleDelete = async () => {
    if (busy.current || (!serverDone && deleteConfirm !== confirmWord)) return;
    busy.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (!serverDone) {
        vibrate(20);
        const result = await deleteAccount(userId);
        setDeleteConfirm('');
        if (!result.ok) {
          setDeleteError(result.step);
          return;
        }
        setServerDone(true);
      }
      const exit = await finishDeletedSession(userId);
      if (exit === 'changed') onBack();
      if (exit === 'exited') window.location.reload();
    } finally {
      busy.current = false;
      setDeleting(false);
    }
  };

  if (serverDone) {
    return (
      <div className="app-container bg-ink-950 min-h-screen flex flex-col items-center justify-center px-6 gap-4">
        <h1 className="font-serif text-2xl text-ivory-50">{text('Account deleted', 'Cuenta eliminada')}</h1>
        {deleting
          ? <p role="status">{text('Signing out…', 'Cerrando sesión…')}</p>
          : <>
            <p role="alert" className="text-ivory-300 text-sm">{text('Your account was deleted. This device still needs to finish cleanup and sign-out. Retrying won’t send another deletion request.', 'Tu cuenta se eliminó. Falta terminar la limpieza y cerrar la sesión en este dispositivo. Reintentar no enviará otra solicitud de eliminación.')}</p>
            <button type="button" onClick={handleDelete} className="btn-primary">{text('Retry device cleanup', 'Reintentar la limpieza del dispositivo')}</button>
          </>}
      </div>
    );
  }

  return (
    <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button type="button" onClick={onBack} disabled={deleting} aria-label={text('Back', 'Volver')} className="btn-ghost"><X size={20} /></button>
        <p className="ui-label">{text("Delete My Account", "Eliminar mi cuenta")}</p><span className="w-10" />
      </header>
      <div key={deleteStep} className="flex-1 min-h-0 overflow-y-auto px-6 mt-4 safe-bottom">
        <div className="animate-fade-in-up pb-8">
          {accountEmail && <p className="text-ivory-300 text-sm mb-4 break-all">{accountEmail}</p>}
          {deleteStep === 0 && (
            <div className="premium-card p-5 border-error/20">
              <div className="flex items-center gap-2 mb-3">
                <AlertCircle size={18} className="text-error" />
                <p className="text-error text-sm font-medium">{text("This is permanent.", "Esta acción es permanente.")}</p>
              </div>
              <p className="text-ivory-400 text-xs leading-relaxed mb-4">{text("Deleting your account removes the following personal records from the active service.", "Al eliminar tu cuenta, se borran los siguientes datos personales del servicio activo.")}</p>
              <ul className="space-y-1 mb-4">
                {(es ? ['Tu perfil y configuración', 'Todos los recuerdos', 'Todas las oraciones y actualizaciones', 'Todas las conversaciones de Pregunta a SOLAPATH', 'Tus datos personales de Familia. Si queda otro adulto en el hogar, se conservan los registros compartidos.', 'Todos tus registros de ALCANCE', 'Todas tus notas de sermones', 'Todos tus registros de Legado, cartas, etapas, hitos y testimonio', 'Membresías de círculos y contenido compartido que creaste'] : ['Your profile and settings', 'All memories', 'All prayers and updates', 'All Ask SOLAPATH conversations', 'Your personal Family data. Shared household records remain if another adult stays in the household.', 'All REACH records', 'All sermon notes', 'All Legacy records, letters, seasons, milestones, and testimony', 'Circle memberships and shared content you created']).map(item => (
                  <li key={item} className="text-ivory-500 text-xs flex items-start gap-2"><span className="text-error mt-0.5">•</span> {item}</li>
                ))}
              </ul>
              <p className="text-ivory-400 text-xs leading-relaxed mb-4">{text(
                'Your recordings, saved transcripts, insights and known interrupted recordings on this device will be removed before the server account is deleted. If cleanup is interrupted, confirm again using the same account. Other devices, external copies and files whose ownership cannot be verified are not covered.',
                'Tus grabaciones, transcripciones guardadas, notas de análisis y grabaciones interrumpidas identificadas en este dispositivo se eliminarán antes de borrar la cuenta del servidor. Si la limpieza se interrumpe, vuelve a confirmar con la misma cuenta. No incluye otros dispositivos, copias externas ni archivos cuya propiedad no pueda verificarse.'
              )}</p>
              <div className="premium-card p-3 mb-4 bg-ink-800/30">
                <p className="text-ivory-500 text-xs leading-relaxed">{text("We keep a record of the deletion. If you purchased a subscription, we keep Apple transaction references, plan history and the original account ID to prevent someone else from claiming your purchase.", "Conservamos un registro de la eliminación. Si compraste una suscripción, guardamos las referencias de las transacciones de Apple, el historial del plan y el identificador de la cuenta original para evitar que otra persona reclame tu compra.")}</p>
              </div>
              <div className="premium-card p-3 mb-4 space-y-2">
                <p className="text-ivory-200 text-sm font-medium">{text('Apple subscriptions', 'Suscripciones de Apple')}</p>
                <p className="text-ivory-400 text-xs leading-relaxed">{text('Deleting your SOLAPATH account does not cancel an Apple subscription. Cancel through Apple to avoid future renewal charges. You can continue deleting your account without cancelling or waiting for expiration.', 'Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple. Cancélala con Apple para evitar futuros cobros de renovación. Puedes continuar con la eliminación de tu cuenta sin cancelar la suscripción ni esperar a que venza.')}</p>
                <p className="text-ivory-400 text-xs leading-relaxed">{text(
                  'A new SOLAPATH account, even with the same email, won’t automatically recover this purchase. If you need help with an active plan, contact support before deleting.',
                  'Una cuenta nueva de SOLAPATH, incluso con el mismo correo, no recuperará automáticamente esta compra. Si necesitas ayuda con un plan activo, comunícate con soporte antes de eliminar tu cuenta.'
                )}</p>
                <button type="button" onClick={() => void openSupport()} className="btn-secondary w-full">{text('Get help with a purchase', 'Ayuda con una compra')}</button>
                {supportLinkError && <p role="alert" className="text-error text-xs">{text('Visit solapath.app/support for help. You can still continue.', 'Visita solapath.app/support para obtener ayuda. Puedes continuar.')}</p>}
                <button type="button" onClick={() => void openSubscriptions()} className="btn-secondary w-full">{text('Manage Apple subscriptions', 'Administrar suscripciones de Apple')}</button>
                {subscriptionLinkError && <p role="alert" className="text-error text-xs">{text('Could not open Apple subscriptions. You can still continue.', 'No se pudieron abrir las suscripciones de Apple. Puedes continuar.')}</p>}
              </div>
              <p className="text-ivory-400 text-xs leading-relaxed mb-4">{text('This action cannot be undone. Consider downloading your data first.', 'Esta acción no se puede deshacer. Considera descargar tus datos primero.')}</p>
              <button onClick={() => setDeleteStep(1)} className="btn-secondary w-full text-error border-error/30 hover:bg-error/10">
                <Trash2 size={16} /> {text("I Understand, Continue", "Entiendo, continuar")}
              </button>
            </div>
          )}
          {deleteStep === 1 && (
            <div className="premium-card p-5 border-error/20">
              <label htmlFor="account-deletion-confirmation" className="block text-ivory-100 font-medium text-sm mb-2">{text("Type DELETE to confirm", "Escribe ELIMINAR para confirmar")}</label>
              <p className="text-ivory-500 text-xs leading-relaxed mb-3">{text("This is your final warning. Type DELETE below to permanently delete your account and personal data, subject to the retention described above.", "Esta es la advertencia final. Escribe ELIMINAR para eliminar permanentemente tu cuenta y tus datos personales, con las excepciones de conservación indicadas anteriormente.")}</p>
              <input
                id="account-deletion-confirmation"
                value={deleteConfirm}
                disabled={deleting}
                autoComplete="off"
                spellCheck={false}
                onChange={e => setDeleteConfirm(e.target.value)}
                placeholder={text("Type DELETE", "Escribe ELIMINAR")}
                className="input-field mb-3"
                autoCapitalize="characters"
              />
              <div className="flex gap-2">
                <button
                  onClick={handleDelete}
                  disabled={deleteConfirm !== confirmWord || deleting}
                  className="btn-secondary flex-1 text-error border-error/30 hover:bg-error/10 disabled:opacity-40"
                >
                  {deleting ? text('Deleting...', 'Eliminando...') : text('Delete My Account', 'Eliminar mi cuenta')}
                </button>
                <button disabled={deleting} onClick={() => { setDeleteStep(0); setDeleteConfirm(''); setDeleteError(null); }} className="btn-secondary">{text("Cancel", "Cancelar")}</button>
              </div>
              {deleteError && <p role="alert" className="text-error text-xs leading-relaxed mt-3">{messages[deleteError]}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
