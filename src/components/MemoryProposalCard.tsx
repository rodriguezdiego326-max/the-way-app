import { useRef, useState } from 'react';
import { Brain, Check, X, Clock, Pencil, ShieldAlert } from 'lucide-react';
import type { MemoryProposal } from '@/lib/intelligenceTypes';
import { saveMemoryProposal } from '@/lib/intelligenceService';
import { vibrate } from '@/lib/utils';

interface MemoryProposalCardProps {
  proposal: MemoryProposal;
  ownerId: string;
  language: 'en' | 'es';
  onDismiss: () => void;
}

const sensitivityConfig: Record<string, { label: string; color: string; icon: typeof ShieldAlert }> = {
  normal: { label: 'Normal', color: 'text-ivory-500', icon: Brain },
  personal: { label: 'Personal', color: 'text-clay-400', icon: ShieldAlert },
  highly_sensitive: { label: 'Highly Sensitive', color: 'text-error', icon: ShieldAlert },
};

export default function MemoryProposalCard({ proposal, ownerId, language, onDismiss }: MemoryProposalCardProps) {
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState(false);
  const es = language === 'es';
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(proposal.content);

  const sens = sensitivityConfig[proposal.sensitivity] || sensitivityConfig.normal;
  const SensIcon = sens.icon;

  async function handleRemember() {
    if (busy.current || !editedContent.trim()) return;
    busy.current = true;
    setSaving(true);
    setError(false);
    vibrate(10);
    try {
      await saveMemoryProposal(ownerId, editedContent.trim(), proposal.type, proposal.sensitivity);
      setSaved(true);
      setTimeout(onDismiss, 800);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (saved) {
    return (
      <div className="premium-card p-4 animate-fade-in border-sage-500/30">
        <div className="flex items-center gap-2">
          <Check size={16} className="text-sage-400" />
          <p className="text-sage-400 text-sm font-medium">{es ? 'SOLAPATH recordará esto.' : 'SOLAPATH will remember this.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="premium-card p-4 animate-fade-in border-gold-500/20">
      <div className="flex items-start gap-3 mb-3">
        <div className="w-9 h-9 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
          <Brain size={16} className="text-gold-300" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-ivory-100 text-sm font-medium">
              {proposal.requires_explicit_opt_in ? (es ? 'SOLAPATH podría recordar:' : 'SOLAPATH could remember:') : (es ? '¿Quieres que SOLAPATH recuerde esto?' : 'Would you like SOLAPATH to remember this?')}
            </p>
            <span className={`flex items-center gap-1 text-[10px] uppercase tracking-wider font-medium ${sens.color}`}>
              <SensIcon size={10} />
              {es ? (proposal.sensitivity === 'highly_sensitive' ? 'Muy sensible' : proposal.sensitivity === 'personal' ? 'Personal' : 'Normal') : sens.label}
            </span>
          </div>

          {editing ? (
            <div className="mt-2">
              <textarea
                autoFocus
                disabled={saving}
                maxLength={4000}
                value={editedContent}
                onChange={(e) => setEditedContent(e.target.value)}
                className="input-field text-xs min-h-[60px] resize-none"
              />
              <button
                onClick={() => {
                  vibrate(6);
                  setEditing(false);
                }}
                className="btn-ghost text-xs mt-1"
              >
                <Check size={12} /> {es ? 'Listo' : 'Done editing'}
              </button>
            </div>
          ) : (
            <p className="text-ivory-400 text-xs leading-relaxed italic">
              "{editedContent}"
            </p>
          )}

          <p className="text-ivory-600 text-xs mt-1.5">{proposal.reason}</p>

          {proposal.requires_explicit_opt_in && (
            <p className="text-clay-400/80 text-[11px] mt-1.5 leading-relaxed">
              {es ? 'Este recuerdo es sensible. Solo se guardará con tu permiso explícito y puedes eliminarlo cuando quieras.' : 'This is a sensitive memory. It will only be saved with your explicit permission and can be deleted anytime.'}
            </p>
          )}
        </div>
      </div>

      {error && <p role="alert" className="text-error text-xs mb-2">{es ? 'No se confirmó el recuerdo. Revisa tus recuerdos guardados y tus permisos antes de volver a intentarlo.' : 'Memory was not confirmed. Check your saved memories and permissions before trying again.'}</p>}
      <div className="flex gap-2 flex-wrap">
        <button
          onClick={handleRemember}
          disabled={saving || !editedContent.trim() || editedContent.length > 4000}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gold-500/15 border border-gold-500/30 text-gold-200 text-sm font-medium transition-all hover:bg-gold-500/25 disabled:opacity-40 no-tap-highlight"
        >
          <Check size={14} />
          {es ? 'Recordar' : 'Remember'}
        </button>
        <button
          disabled={saving}
          onClick={() => {
            vibrate(6);
            setEditing(!editing);
          }}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-ink-800/50 border border-ink-700/40 text-ivory-400 text-sm font-medium transition-all hover:bg-ink-700/50 no-tap-highlight"
        >
          <Pencil size={14} />
          {es ? 'Editar' : 'Edit'}
        </button>
        <button
          disabled={saving}
          onClick={() => {
            vibrate(6);
            onDismiss();
          }}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-ink-800/50 border border-ink-700/40 text-ivory-400 text-sm font-medium transition-all hover:bg-ink-700/50 no-tap-highlight"
        >
          <Clock size={14} />
          {es ? 'Solo por ahora' : 'Just for now'}
        </button>
        <button
          disabled={saving}
          onClick={() => {
            vibrate(6);
            onDismiss();
          }}
          aria-label={es ? 'Descartar' : 'Dismiss'}
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-ink-800/50 border border-ink-700/40 text-ivory-500 transition-all hover:text-ivory-300 no-tap-highlight"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

