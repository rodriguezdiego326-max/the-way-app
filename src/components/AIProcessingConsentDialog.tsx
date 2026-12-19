import { useLanguage } from '@/lib/i18n';
import { useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { openPrivacyPolicy } from '@/lib/privacyConfig';

interface Props {
  open: boolean;
  onAllow: () => Promise<void>;
  onNotNow: () => void;
}

export default function AIProcessingConsentDialog({ open, onAllow, onNotNow }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAllow = async () => {
    setSaving(true);
    setError(null);
    try {
      await onAllow();
    } catch {
      setError(es ? 'No pudimos guardar tu permiso. Vuelve a intentarlo.' : 'Could not save your permission. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleNotNow = () => {
    if (saving) return;
    setError(null);
    onNotNow();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center px-4 animate-fade-in" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      <div className="absolute inset-0 bg-ink-950/60" onClick={handleNotNow} />
      <div role="dialog" aria-modal="true" aria-labelledby="ai-consent-title" className="relative w-full max-w-lg max-h-[85vh] overflow-y-auto bg-ink-800/95 backdrop-blur-md border border-ivory-500/20 rounded-2xl p-5 shadow-xl shadow-ink-950/50 animate-fade-in-up mb-4">
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck size={18} className="text-ivory-200" />
          <p id="ai-consent-title" className="text-ivory-50 text-base font-medium font-serif">{es ? "Procesamiento con IA y privacidad" : "AI Processing & Privacy"}</p>
        </div>
        <div className="space-y-3 text-ivory-300 text-sm leading-relaxed mb-4">
          <p className="text-ivory-50 font-medium">{es ? "SOLAPATH usa OpenAI para generar respuestas con IA." : "SOLAPATH uses OpenAI to generate AI-assisted answers."}</p>
          <p>{es ? "Cuando usas una función de IA, se envía tu pregunta a OpenAI para generar una respuesta." : "When you use an AI feature, the question you submit is sent to OpenAI to generate a response."}</p>
          <p>{es ? "Si activaste Memoria, SOLAPATH también puede enviar datos pertinentes de tu perfil, recuerdos, estudios, oraciones o conversaciones recientes. Solo se envía lo necesario para responder, sin incluir tu historial completo." : "If Memory is enabled, SOLAPATH may also send only the relevant profile, memory, study, prayer, or recent conversation context needed for that response. SOLAPATH does not send your entire history."}</p>
          <p>{es ? "OpenAI es un proveedor de servicios externo." : "OpenAI is a third-party service provider."}</p>
          <p>{es ? 'Puedes retirar este permiso en cualquier momento en ' : 'You can withdraw this permission at any time in '}<span className="text-ivory-50">{es ? 'Tú → Privacidad y datos' : 'You → Privacy & Data'}</span>.</p>
          <p className="text-ivory-400 text-xs">{es ? "Si decides no dar permiso, puedes seguir usando las funciones de SOLAPATH que no requieren IA." : "Declining does not prevent you from using SOLAPATH's non-AI features."}</p>
        </div>
        <button
          type="button"
          onClick={() => void openPrivacyPolicy()}
          className="inline-flex items-center gap-1.5 text-sm text-ivory-200 underline underline-offset-4 mb-4 hover:text-ivory-50"
        >
          {es ? 'Ver política de privacidad' : 'View Privacy Policy'} <ExternalLink size={14} />
        </button>
        {error && <p role="alert" className="text-error text-xs mb-3">{error}</p>}
        <div className="flex flex-col gap-2">
          <button onClick={handleAllow} disabled={saving} className="btn-primary w-full disabled:opacity-40">
            {saving ? (es ? 'Guardando...' : 'Saving...') : (es ? 'Permitir el procesamiento con IA' : 'Allow AI Processing')}
          </button>
          <button onClick={handleNotNow} disabled={saving} className="btn-secondary w-full">
            {es ? 'Ahora no' : 'Not Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
