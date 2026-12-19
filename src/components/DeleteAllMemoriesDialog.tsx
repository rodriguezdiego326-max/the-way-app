import { useLanguage } from '@/lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { vibrate } from '@/lib/utils';

interface Props {
  ownerId: string;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

export default function DeleteAllMemoriesDialog(props: Props) {
  if (!props.open || !props.ownerId) return null;
  return <ConfirmDeletion key={props.ownerId} {...props} />;
}

function ConfirmDeletion({ ownerId, onClose, onDeleted }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);



  const close = () => {
    if (pending.current) return;
    setError(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (pending.current) return;
    const task = new AbortController();
    pending.current = task;
    setDeleting(true);
    setError(null);
    vibrate(20);
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (task.signal.aborted) return;
      if (authError || data.user?.id !== ownerId) throw new Error('account_changed');
      const { error: deleteError } = await supabase.from('memories')
        .delete().eq('user_id', ownerId).abortSignal(task.signal);
      if (deleteError || task.signal.aborted) throw new Error('delete_failed');
    } catch {
      if (!task.signal.aborted) setError(es
        ? 'No pudimos eliminar tus recuerdos. Comprueba tu cuenta e inténtalo de nuevo.'
        : 'We could not delete your memories. Check your account and try again.');
      return;
    } finally {
      pending.current = null;
      if (!task.signal.aborted) setDeleting(false);
    }
    onDeleted();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center px-4 animate-fade-in" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      <div className="absolute inset-0 bg-ink-950/60" onClick={close} />
      <div role="alertdialog" aria-labelledby="delete-all-memories-title" className="relative w-full max-w-lg bg-ink-800/95 backdrop-blur-md border border-error/30 rounded-2xl p-5 shadow-xl shadow-ink-950/50 animate-fade-in-up mb-4">
        <div className="flex items-center gap-2 mb-2">
          <AlertCircle size={18} className="text-error" />
          <p id="delete-all-memories-title" className="text-ivory-50 text-base font-medium font-serif">{es ? '¿Eliminar todos los recuerdos?' : 'Delete All Memories?'}</p>
        </div>
        <p className="text-ivory-400 text-sm leading-relaxed mb-3">
          {es ? 'Se eliminarán permanentemente todos tus recuerdos guardados en SOLAPATH. Esta acción no se puede deshacer.' : 'This permanently deletes all saved SOLAPATH memories. It cannot be undone.'}
        </p>
        <p className="text-ivory-500 text-xs leading-relaxed mb-4">
          {es ? 'Se conservarán tu cuenta, tus oraciones, datos de Familia, conversaciones de Preguntar, notas bíblicas, marcadores, resaltados y demás registros.' : 'Your account, prayers, Family data, Ask conversations, Bible notes, bookmarks, highlights, and other records are not affected.'}
        </p>
        {error && <p role="alert" className="text-error text-xs mb-3">{error}</p>}
        <div className="flex flex-col gap-2">
          <button
            onClick={handleConfirm}
            disabled={deleting}
            className="btn-secondary w-full text-error border-error/30 hover:bg-error/10 disabled:opacity-40"
          >
            <Trash2 size={16} /> {deleting ? (es ? 'Eliminando...' : 'Deleting...') : (es ? 'Eliminar todos los recuerdos' : 'Delete All Memories')}
          </button>
          <button onClick={close} disabled={deleting} className="btn-secondary w-full">
            {es ? 'Cancelar' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
