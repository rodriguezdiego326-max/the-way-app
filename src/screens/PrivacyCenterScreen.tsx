import { useMemoryPreference } from '@/hooks/useMemoryPreference';
import { useState, useCallback, useEffect, useRef } from 'react';
import { X, Shield, Download, Trash2, Brain, Heart, BookOpen, Users, Church, BookHeart, Lock, FileText, Mic } from 'lucide-react';
import { vibrate } from '@/lib/utils';
import AccountDeletionScreen from '@/screens/AccountDeletionScreen';
import { useLanguage } from '@/lib/i18n';
import { grantAiConsent, withdrawAiConsent, hasCurrentAiConsent } from '@/lib/aiConsent';
import { openPrivacyPolicy } from '@/lib/privacyConfig';
import AIProcessingConsentDialog from '@/components/AIProcessingConsentDialog';
import { exportWithCleanupQueue } from '@/lib/dataExportCleanup';
import { exportPersonalAccountData } from '@/lib/dataExport';
import { trackLogin } from '@/lib/sameLogin';
import { supabase } from '@/lib/supabase';
import { deliverDataExport, ExportFileError } from '@/lib/dataExportFile';
import { shareDeviceSermonExport } from '@/lib/deviceSermonExport';
import DeleteAllMemoriesDialog from '@/components/DeleteAllMemoriesDialog';
import type { Profile } from '@/lib/types';

interface Props {
  profile: Profile;
  onBack: () => void;
  onProfileUpdate?: () => void;
  exportOnly?: boolean;
  extendedExport?: boolean;
  exportCollector?: typeof exportPersonalAccountData;
}

type Section = 'main' | 'stores' | 'ai_data' | 'recording' | 'download' | 'delete';
type DownloadPhase = 'idle' | 'file' | 'share';

export default function PrivacyCenterScreen({ profile, onBack, onProfileUpdate, exportOnly = false, extendedExport = false, exportCollector = exportPersonalAccountData }: Props) {
  return <PrivacyCenterContent key={profile.id + (extendedExport ? '-extended' : '-standard')} profile={profile} onBack={onBack} onProfileUpdate={onProfileUpdate} exportOnly={exportOnly} extendedExport={extendedExport} exportCollector={exportCollector} />;
}

function PrivacyCenterContent({ profile, onBack, onProfileUpdate, exportOnly, extendedExport, exportCollector = exportPersonalAccountData }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const [section, setSection] = useState<Section>(exportOnly ? 'download' : 'main');
  const [aiConsentDialogOpen, setAiConsentDialogOpen] = useState(false);
  const [aiConsentBusy, setAiConsentBusy] = useState(false);
  const [aiConsentError, setAiConsentError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportData, setExportData] = useState<Record<string, unknown> | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadPhase, setDownloadPhase] = useState<DownloadPhase>('idle');
  const [deviceExporting, setDeviceExporting] = useState(false);
  const [deviceExportError, setDeviceExportError] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const memory = useMemoryPreference(profile, onProfileUpdate);
  const [memoryDialogOpen, setMemoryDialogOpen] = useState(false);
  const exportTask = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  // Keep only the login comparison in memory. The file does not contain it.
  const exportLogin = useRef<ReturnType<typeof trackLogin> | null>(null);
  const verifyExportLogin = useCallback(async (task: AbortController, checkUser = false) => {
    const { signal } = task;
    if (signal.aborted || !mounted.current) throw new Error('export_session_changed');
    let onAbort: () => void;
    const deadline = new Promise<never>((_, reject) => {
      onAbort = () => reject(new Error('export_session_changed'));
    });
    signal.addEventListener('abort', onAbort!, { once: true });
    // On resume a resolved bridge call can run before its overdue timer.
    // The user and session checks share one verification window.
    const until = Date.now() + 15000;
    const timer = setTimeout(onAbort!, 15000);
    try {
      if (checkUser) {
        const { data, error } = await Promise.race([supabase.auth.getUser(), deadline]);
        if (Date.now() >= until || error || data?.user?.id !== profile.id || signal.aborted) throw new Error('export_session_changed');
      }
      const { data, error } = await Promise.race([supabase.auth.getSession(), deadline]);
      const login = data.session;
      if (Date.now() >= until || error || !login?.access_token || login.user.id !== profile.id ||
          signal.aborted || !mounted.current || (exportLogin.current && !exportLogin.current(login))) {
        throw new Error('export_session_changed');
      }
      return exportLogin.current ??= trackLogin(login);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort!);
    }
  }, [profile.id]);

  useEffect(() => {
    mounted.current = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== profile.id || (exportLogin.current && !exportLogin.current(session))) {
        exportLogin.current = null;
        exportTask.current?.abort();
        setAiConsentDialogOpen(false);
        setMemoryDialogOpen(false);
        setExportData(null);
        setExportError(null);
        setDownloadError(null);
        setDeviceExportError(false);
      }
    });
    return () => {
      mounted.current = false;
      exportLogin.current = null;
      exportTask.current?.abort();
      subscription.unsubscribe();
    };
  }, [profile.id]);

  const handleExport = useCallback(async () => {
    if (exportTask.current) return;
    const task = new AbortController();
    exportTask.current = task;
    setExporting(true);
    setExportData(null);
    setExportError(null);
    setDownloadError(null);
    try {
      exportLogin.current = null;
      const original = await verifyExportLogin(task);
      const data = await exportWithCleanupQueue(exportCollector, profile.id, task.signal, original);
      await verifyExportLogin(task);
      if (extendedExport && (data.export_manifest as { schema_version?: number } | undefined)?.schema_version !== 9) {
        throw new Error('export_scope_changed');
      }
      if (mounted.current && !task.signal.aborted) {
        setExportData(data);
        vibrate(10);
      }
    } catch {
      exportLogin.current = null;
      if (mounted.current && !task.signal.aborted) {
        setExportError(es ? 'No pudimos preparar tu exportación. Inténtalo de nuevo.' : 'We could not prepare your export. Please try again.');
      }
    } finally {
      if (exportTask.current === task) exportTask.current = null;
      if (task.signal.aborted) exportLogin.current = null;
      if (mounted.current) setExporting(false);
    }
  }, [profile.id, es, exportCollector, extendedExport, verifyExportLogin]);

  const handleDownload = async () => {
    if (!exportData || downloadPhase !== 'idle' || exportTask.current) return;
    const task = new AbortController();
    exportTask.current = task;
    setDownloadError(null);
    setDownloadPhase('file');
    vibrate(10);
    try {
      const checkLogin = async (checkUser = false) => {
        try {
          if (!exportLogin.current) throw new Error('export_session_changed');
          await verifyExportLogin(task, checkUser);
        } catch {
          exportLogin.current = null;
          if (mounted.current) setExportData(null);
          throw new Error('export_session_changed');
        }
      };
      await checkLogin(true);
      await deliverDataExport(exportData, phase => {
        if (mounted.current && !task.signal.aborted) setDownloadPhase(phase);
      }, task.signal, checkLogin);
    } catch (err) {
      if (mounted.current && !task.signal.aborted) {
        setDownloadError(es ? (err instanceof ExportFileError && err.code === 'export_cache_cleanup_failed'
          ? 'No pudimos eliminar un archivo temporal de exportación. Vuelve a abrir la app e inténtalo de nuevo.'
          : 'No pudimos preparar o compartir el archivo. Inténtalo de nuevo.') :
          err instanceof ExportFileError ? err.message : 'Something went wrong. Please try again.');
      }
    } finally {
      if (exportTask.current === task) exportTask.current = null;
      if (mounted.current) setDownloadPhase('idle');
    }
  };

  const handleDeviceExport = async () => {
    if (exportTask.current) return;
    const task = new AbortController();
    exportTask.current = task;
    setDeviceExporting(true);
    setDeviceExportError(false);
    try {
      await shareDeviceSermonExport(profile.id, () => undefined, task.signal);
    } catch {
      if (mounted.current && !task.signal.aborted) setDeviceExportError(true);
    } finally {
      if (exportTask.current === task) exportTask.current = null;
      if (mounted.current) setDeviceExporting(false);
    }
  };

  const handleAllowAiFromPrivacy = async () => {
    await grantAiConsent(profile.id);
    onProfileUpdate?.();
    setAiConsentDialogOpen(false);
  };

  const handleWithdrawAi = async () => {
    setAiConsentBusy(true);
    setAiConsentError(null);
    vibrate(10);
    try {
      await withdrawAiConsent(profile.id);
      onProfileUpdate?.();
    } catch {
      setAiConsentError(text('Could not withdraw your AI permission. Please try again.', 'No pudimos retirar tu permiso para usar la IA. Vuelve a intentarlo.'));
    } finally {
      setAiConsentBusy(false);
    }
  };

  const sections = [
    { icon: Shield, label: text('What SOLAPATH Stores', 'Qué guarda SOLAPATH'), desc: text('Understand your data', 'Conoce tus datos'), onClick: () => setSection('stores') },
    { icon: FileText, label: text('Privacy Policy', 'Política de privacidad'), desc: text('Read how SOLAPATH collects, uses, protects, and deletes data.', 'Consulta cómo SOLAPATH recopila, usa, protege y elimina tus datos.'), onClick: () => void openPrivacyPolicy() },
    { icon: Brain, label: text('AI & My Data', 'La IA y mis datos'), desc: text('How AI uses your context', 'Cómo usa la IA tu información'), onClick: () => setSection('ai_data') },
    { icon: Mic, label: text('Recording & Transcription', 'Grabación y transcripción'), desc: text('How sermon audio, transcripts, and insights are handled', 'Cómo se manejan el audio, las transcripciones y las reflexiones de los sermones'), onClick: () => setSection('recording') },
    { icon: Download, label: text('Download My Data', 'Descargar mis datos'), desc: text('Export your data as JSON', 'Exporta tus datos como JSON'), onClick: () => setSection('download') },
    { icon: Trash2, label: text('Delete My Account', 'Eliminar mi cuenta'), desc: text('Permanently remove your data', 'Elimina tus datos permanentemente'), onClick: () => setSection('delete') },
  ];

  if (section === 'recording') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost" aria-label={text('Back', 'Volver')}><X size={20} /></button>
          <p className="ui-label">{text('Recording & Transcription', 'Grabación y transcripción')}</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-6">
            <section className="space-y-3">
              <p className="ui-label">{text("Recording", "Grabación")}</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Why Recordings Exist", "Para qué sirve la grabación")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("You can record a sermon with SOLAPATH to listen back later. Recording happens on your device.", "Puedes grabar un sermón en tu dispositivo con SOLAPATH para volver a escucharlo.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Where Recordings Live", "Dónde se guardan las grabaciones")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Your original recordings stay on this device, excluded from device backups. They are never sent anywhere unless you choose to transcribe them.", "Las grabaciones originales se guardan en este dispositivo y se excluyen de las copias de seguridad. Solo se envían si decides transcribirlas.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("How to Delete", "Cómo eliminar una grabación")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Open a recording and choose Delete. This removes its audio, its transcript, and any Sermon Insights from this device. A discussion you already shared with a Circle stays there until you delete it in that Circle, and a Family discussion stays in your Family until you delete it there.", "Abre la grabación y selecciona Eliminar. Se borrarán del dispositivo el audio, la transcripción y las reflexiones del sermón. Si ya compartiste una conversación en un Círculo o en Familia, seguirá allí hasta que la elimines en ese espacio.")}</p>
              </div>
            </section>

            <section className="space-y-3">
              <p className="ui-label">{text("Transcription", "Transcripción")}</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Why Audio Is Sent", "Por qué se envía el audio")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Only when you tap Transcribe Sermon on a saved recording, SOLAPATH temporarily sends that one recording to create a written transcript. Live audio is never sent.", "Solo cuando eliges transcribir un sermón guardado, SOLAPATH envía temporalmente esa grabación para convertirla en texto. Nunca se envía el audio en vivo.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Who Processes It", "Quién procesa el audio")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("A third-party AI transcription service converts the sermon audio into text.", "Un servicio externo de transcripción con IA convierte el audio del sermón en texto.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("What It Is Used For", "Cómo se usa el audio")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("The audio is used only to create the transcript. It is not added to your SOLAPATH Memory and is not used for other features.", "El audio se usa exclusivamente para generar la transcripción. No se incorpora a la memoria de SOLAPATH ni se usa para otras funciones.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Temporary Audio", "Copia temporal del audio")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("The audio copy uploaded for transcription is removed once processing finishes, is cancelled, or fails. Your original recording on this device is never changed.", "La copia que se envía para transcribir se elimina al terminar el proceso, incluso si se cancela o falla. La grabación original del dispositivo permanece intacta.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Where the Transcript Lives", "Dónde se guarda la transcripción")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Transcripts are saved on this device with the sermon. Deleting a transcript keeps the recording and removes its Sermon Insights; deleting a recording removes all three.", "La transcripción se guarda con el sermón en este dispositivo. Si eliminas la transcripción, conservas la grabación y se borran las reflexiones del sermón. Si eliminas la grabación, se borran las tres.")}</p>
              </div>
            </section>

            <section className="space-y-3">
              <p className="ui-label">{text("Sermon Insights", "Reflexiones del sermón")}</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Created Only When You Ask", "Solo se generan cuando las solicitas")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Insights such as a summary, main points, scriptures mentioned, and reflection questions are created only when you tap Generate Sermon Insights. Nothing is created automatically.", "El resumen, los puntos principales, los pasajes bíblicos mencionados y las preguntas de reflexión se generan únicamente cuando lo solicitas.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("What Is Sent", "Qué se envía")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Only the text of that sermon's transcript is sent to a third-party AI service to create the insights. Audio is not sent again.", "Para generar las reflexiones se envía a un servicio externo de IA solo el texto de la transcripción de ese sermón. El audio no se vuelve a enviar.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Where Insights Live", "Dónde se guardan las reflexiones")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Insights are saved on this device and are not used for Memory or Ask. They leave your device only if you choose to share a discussion with a Circle, and then only the parts you select. A Family discussion you save is kept in your private Family Profile and does not include your recording, transcript, or full Sermon Insights.", "Las reflexiones se guardan en este dispositivo y no se usan en Memoria ni en Preguntar. Si compartes una conversación en un Círculo, solo se comparten las partes que elijas. Las conversaciones que guardas en tu perfil privado de Familia no incluyen la grabación, la transcripción ni las reflexiones completas.")}</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Not a Doctrinal Check", "Alcance de las reflexiones")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">{text("Insights are a study aid based on the transcript. They do not grade the teaching or check it for accuracy. Transcripts can contain errors, so compare them with the sermon when it matters.", "Las reflexiones ayudan a estudiar la transcripción. No evalúan la doctrina ni verifican la exactitud de la enseñanza. La transcripción puede contener errores. Compárala con el sermón cuando necesites precisión.")}</p>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'stores') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost" aria-label={text('Back', 'Volver')}><X size={20} /></button>
          <p className="ui-label">{text('What SOLAPATH Stores', 'Qué guarda SOLAPATH')}</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-3">
            <DataCategory icon={Users} title={text("Account Information", "Información de la cuenta")} desc={text("Your display name, life stage, season, preferred translation, theological depth, and onboarding settings.", "Nombre, etapa de vida, temporada, traducción preferida, profundidad teológica y configuración inicial.")} visibility="PRIVATE" />
            <DataCategory icon={Brain} title={text("What SOLAPATH Remembers", "Lo que SOLAPATH recuerda")} desc={text("Memories derived from your walks, prayers, reflections, and check-ins. You can view, disable, or delete all memories.", "Recuerdos de tus caminatas, oraciones, reflexiones y registros. Puedes verlos, desactivar la memoria o eliminarlos.")} visibility="PRIVATE" />
            <DataCategory icon={Heart} title={text("Prayers", "Oraciones")} desc={text("Your prayer requests, updates, and status. Prayers are private unless you explicitly share them in a Circle.", "Tus peticiones, actualizaciones y estado. Son privadas salvo que decidas compartirlas en un círculo.")} visibility="PRIVATE" />
            <DataCategory icon={BookOpen} title={text("Ask SOLAPATH Conversations", "Conversaciones de Pregunta a SOLAPATH")} desc={text("Your questions and AI responses. These are private and never shared with Circles, Church, or accountability partners.", "Tus preguntas y las respuestas de la IA. No se comparten con los círculos, la iglesia ni tus compañeros de apoyo.")} visibility="PRIVATE" />
            <DataCategory icon={Shield} title={text('Membership and Ask usage', 'Membresía y uso de consultas')} desc={text(
              'When you use these features, SOLAPATH can link Apple transaction references, plan changes and daily request counts to your account. Family sharing records include invitations, eligibility decisions and access changes.',
              'Al usar estas funciones, SOLAPATH puede asociar a tu cuenta las referencias de transacciones de Apple, los cambios de plan y el número de consultas diarias. Los registros de Familia incluyen invitaciones, decisiones de elegibilidad y cambios de acceso.'
            )} visibility="PRIVATE" />
            <DataCategory icon={Users} title={text("Family Records", "Registros familiares")} desc={text("Family Walks, family prayers, children's questions, and parent reflections. Parent-controlled with heightened child privacy.", "Caminatas, oraciones en familia, preguntas de los hijos y reflexiones de los padres. Los padres controlan estos datos.")} visibility="PRIVATE" />
            <DataCategory icon={Heart} title={text("REACH Records", "Registros de ALCANCE")} desc={text("People you're praying for and gospel conversation notes. Minimized third-party data — no addresses or phone numbers required.", "Personas por quienes oras y notas de conversaciones sobre el evangelio. No necesitas agregar direcciones ni teléfonos.")} visibility="PRIVATE" />
            <DataCategory icon={Users} title={text("Circle Shared Records", "Registros del círculo")} desc={text("Prayers, reflections, and sermon discussions you choose to share within a Circle. Only visible to Circle members.", "Oraciones, reflexiones y conversaciones sobre sermones que decides compartir con los miembros del círculo.")} visibility="CIRCLE" />
            <DataCategory icon={Church} title={text("Church Records", "Registros de la iglesia")} desc={text("Sermon notes and church-related reflections you create. Church admins cannot access your private data.", "Notas de sermones y reflexiones que creas. Los administradores de la iglesia no pueden ver tus datos privados.")} visibility="PRIVATE" />
            <DataCategory icon={BookHeart} title={text("Legacy Records", "Legado")} desc={text("Your intentional permanent record — events, seasons, letters, milestones, testimony. Fully private unless you explicitly share.", "Eventos, etapas, cartas, logros, testimonio y referencias bíblicas. Tú eliges qué compartir.")} visibility="PRIVATE" />
          </div>
        </div>
      </div>
    );
  }

  if (section === 'ai_data') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost" aria-label={text('Back', 'Volver')}><X size={20} /></button>
          <p className="ui-label">{text('AI & My Data', 'La IA y mis datos')}</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-3">
            <div className="premium-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-ivory-100 font-medium text-sm">{text("Third-Party AI Processing", "Procesamiento por un servicio externo de IA")}</p>
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${hasCurrentAiConsent(profile) ? 'text-success border-success/40' : 'text-ivory-300 border-ivory-500/30'}`}>
                  {hasCurrentAiConsent(profile) ? text('Allowed', 'Permitido') : text('Not Allowed', 'No permitido')}
                </span>
              </div>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("SOLAPATH uses OpenAI to generate AI-assisted answers. When permission is enabled, your question and only the relevant personal context needed for the response may be sent to OpenAI.", "SOLAPATH usa OpenAI para generar respuestas con IA. Si das permiso, se pueden enviar a OpenAI tu pregunta y solo los datos personales pertinentes para responderla.")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("Withdrawing permission does not automatically delete existing conversations or memories. You can delete those separately, or delete your account.", "Retirar el permiso no elimina las conversaciones ni los recuerdos existentes. Puedes borrarlos por separado o eliminar tu cuenta.")}</p>
              {aiConsentError && <p role="alert" className="text-error text-xs">{aiConsentError}</p>}
              {hasCurrentAiConsent(profile) ? (
                <button onClick={handleWithdrawAi} disabled={aiConsentBusy} className="btn-secondary w-full text-sm disabled:opacity-40">
                  {aiConsentBusy ? text('Withdrawing...', 'Retirando permiso...') : text('Withdraw AI Permission', 'Retirar permiso para usar la IA')}
                </button>
              ) : (
                <button onClick={() => setAiConsentDialogOpen(true)} className="btn-primary w-full text-sm">
                  {text('Allow AI Processing', 'Permitir el procesamiento con IA')}
                </button>
              )}
            </div>
            <AIProcessingConsentDialog
              open={aiConsentDialogOpen}
              onAllow={handleAllowAiFromPrivacy}
              onNotNow={() => setAiConsentDialogOpen(false)}
            />
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text("When Personal Context Is Used", "Cuándo se usan tus datos personales")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("With your permission, SOLAPATH sends your question to OpenAI to generate an answer. If Memory is on, SOLAPATH may include relevant memories about your life stage, circumstances and goals. It does not send your entire history.", "Si das permiso y haces una pregunta, SOLAPATH la envía a OpenAI, un proveedor externo de IA, para generar una respuesta. Si activaste Memoria, también puede incluir recuerdos relevantes sobre tu etapa de vida, tus circunstancias y tus metas. No se envía todo tu historial.")}</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text("When the Theological Library Is Used", "Cuándo se consulta la biblioteca teológica")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("For theological questions, SOLAPATH retrieves from a verified theological Library (creeds, confessions, catechisms, historic theologians). This is separate from your personal context. Retrieved theology is clearly labeled and cited.", "Para preguntas teológicas, SOLAPATH consulta una biblioteca de credos, confesiones, catecismos y obras de teólogos históricos. Las fuentes teológicas se consultan por separado de tus datos personales y se identifican con citas.")}</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text("How Memory Works", "Cómo funciona la memoria")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("Memory is transparent and user-controlled. You can view every memory, disable memory entirely, delete individual memories, or delete all memories at once.", "Tú controlas la memoria. Puedes ver cada recuerdo, desactivar la memoria, borrar recuerdos específicos o eliminarlos todos a la vez.")}</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text("AI Is Not Divine Authority", "La IA no tiene autoridad divina")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("AI assists with personalization, explanations, study support, organization, and reflection prompts. AI is not Scripture, divine revelation, a pastor, therapist, doctor, lawyer, or emergency service.", "La IA ayuda a personalizar, explicar, organizar, estudiar y reflexionar. No es la Escritura ni una revelación divina. Tampoco sustituye a un pastor, terapeuta, médico, abogado o servicio de emergencias.")}</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text("Legacy Retrieval Is Separate", "Los registros de Legado se consultan por separado")}</p>
              <p className="text-ivory-500 text-xs leading-relaxed">{text("Your personal Legacy records are never mixed into the global theological Library. They remain distinct retrieval layers.", "Tus registros personales de Legado se mantienen separados de la biblioteca teológica general.")}</p>
            </div>
            <button
              onClick={() => { vibrate(10); void memory.toggle(); }}
              disabled={memory.busy}
              className="btn-secondary w-full text-sm disabled:opacity-40"
            >
              {memory.busy ? text('Saving…', 'Guardando…') : memory.value ? text('Disable Memory', 'Desactivar memoria') : text('Enable Memory', 'Activar memoria')}
            </button>
            {memory.failed && <p role="alert" className="text-error text-xs">{text(
              'Could not confirm the memory setting. Check your account and try again.',
              'No pudimos confirmar el ajuste de memoria. Comprueba tu cuenta e inténtalo de nuevo.'
            )}</p>}
            <button
              onClick={() => {
                vibrate(15);
                setMemoryDialogOpen(true);
              }}
              className="btn-secondary w-full text-sm text-error border-error/30"
            >
              <Trash2 size={14} /> {text('Delete All Memories', 'Eliminar todos los recuerdos')}
            </button>
            <DeleteAllMemoriesDialog
              ownerId={profile.id}
              open={memoryDialogOpen}
              onClose={() => setMemoryDialogOpen(false)}
              onDeleted={() => vibrate(10)}
            />
          </div>
        </div>
      </div>
    );
  }

  if (section === 'download') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => { exportTask.current?.abort(); exportLogin.current = null; setExportData(null); if (exportOnly) onBack(); else setSection('main'); }} className="btn-ghost" aria-label={text('Back', 'Volver')}><X size={20} /></button>
          <p className="ui-label">{text('Download My Data', 'Descargar mis datos')}</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up">
            <div className="premium-card p-5 mb-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text('Export Your Data', 'Exportar tus datos')}</p>
              <p className="text-ivory-500 text-xs leading-relaxed mb-4">{extendedExport ? text(
                'Download your listed account records as JSON. These include your profile, prayers, study history, eligible household and community records, your invitation history, push notification records, communication preferences and email history. Your membership records can include Apple transaction references, Family access decisions and daily Ask counts. Device recordings are separate.',
                'Descarga en JSON los registros de tu cuenta. Incluyen tu perfil, oraciones, historial de estudio, datos familiares y comunitarios a los que tienes acceso, invitaciones, registros de notificaciones, preferencias de comunicación e historial de correo. La membresía puede incluir referencias de transacciones de Apple, decisiones de acceso familiar y recuentos diarios de consultas. Las grabaciones del dispositivo se exportan por separado.'
              ) : text(
                'Download your profile, memories, prayers and updates, walks and reflections, Ask conversations, Bible annotations and reading progress, preferences, personal REACH and Legacy records, feedback, and saved server transcripts as JSON. Shared Family records and catechism progress come from households where you are an owner or adult member. Protected service records, other community activity, and device-only recordings are not included.',
                'Descarga tu perfil, memorias, oraciones y actualizaciones, Caminatas y reflexiones, conversaciones de Preguntar, anotaciones bíblicas y progreso de lectura, preferencias, registros personales de ALCANCE y Legado, comentarios y transcripciones guardadas en el servidor en JSON. Los registros familiares compartidos y el progreso del catecismo provienen de los hogares donde eres titular o miembro adulto. No se incluyen registros de servicios protegidos, otras actividades comunitarias ni grabaciones guardadas solo en el dispositivo.',
              )}</p>
              <p className="text-ivory-500 text-xs leading-relaxed mb-4">{text(
                'The app removes its temporary file after sharing or cancellation and reports any cleanup failure. Copies you save or send remain wherever you put them; signing out cannot remove those copies.',
                'La app elimina su archivo temporal al terminar o cancelar la acción de compartir e informa si la eliminación falla. Las copias que guardes o envíes permanecen en su destino; cerrar sesión no las elimina.',
              )}</p>
              {!exportData && (
                <>
                  {exportError && <p role="alert" className="text-error text-xs mb-3">{exportError}</p>}
                  {downloadError && <p role="alert" className="text-error text-xs mb-3">{downloadError}</p>}
                  <button onClick={handleExport} disabled={exporting || deviceExporting} className="btn-primary w-full">
                    <Download size={16} /> {exporting ? text('Preparing Export...', 'Preparando exportación...') : exportError ? text('Try Again', 'Intentar de nuevo') : text('Request Data Export', 'Solicitar exportación de datos')}
                  </button>
                </>
              )}
              {exportData && (
                <>
                  <div className="premium-card p-3 mb-3 bg-sage-500/5 border-sage-500/20">
                    <p className="text-sage-300 text-xs font-medium">{text('Export ready', 'Exportación lista')}</p>
                    <p className="text-ivory-500 text-xs mt-1">{text('The listed records are ready to download', 'Los registros indicados están listos para descargar')}</p>
                  </div>
                  <button onClick={handleDownload} disabled={downloadPhase !== 'idle' || deviceExporting} className="btn-primary w-full disabled:opacity-60">
                    <Download size={16} />{' '}
                    {downloadPhase === 'file' ? text('Preparing file…', 'Preparando archivo…') : downloadPhase === 'share' ? text('Opening Share Sheet…', 'Abriendo opciones para compartir…') : text('Download JSON File', 'Descargar archivo JSON')}
                  </button>
                  {downloadError && <p role="alert" className="text-error text-xs mt-3">{downloadError}</p>}
                </>
              )}
            </div>
            <div className="premium-card p-5 mb-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">{text('Export recordings on this device (text)', 'Exportar grabaciones de este dispositivo (texto)')}</p>
              <p className="text-ivory-500 text-xs leading-relaxed mb-4">{text(
                'Separate JSON file with your saved recording details, transcripts, insights, and unfinished-recording metadata. Original audio, other devices, and other accounts are not included. The file may contain private sermon text. Copies saved or shared outside the app cannot be recalled.',
                'Archivo JSON separado con los detalles de tus grabaciones, transcripciones, análisis y datos de grabaciones sin finalizar. No incluye archivos de audio originales, otros dispositivos ni otras cuentas. Puede contener texto privado de sermones. Las copias guardadas o compartidas fuera de la app no se pueden recuperar.',
              )}</p>
              {deviceExportError && <p role="alert" className="text-error text-xs mb-3">{text('Could not prepare or share this device export. Reopen the app and try again.', 'No pudimos preparar o compartir esta exportación. Vuelve a abrir la app e inténtalo de nuevo.')}</p>}
              <button type="button" className="btn-secondary w-full" onClick={handleDeviceExport} disabled={deviceExporting || exporting || downloadPhase !== 'idle'}>
                <Download size={16} /> {deviceExporting ? text('Preparing device export…', 'Preparando exportación del dispositivo…') : text('Export recording text', 'Exportar texto de grabaciones')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'delete') {
    return <AccountDeletionScreen key={profile.id} userId={profile.id} language={language} onBack={() => setSection('main')} />;
  }

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button onClick={onBack} className="btn-ghost" aria-label={text('Back', 'Volver')}><X size={20} /></button>
        <p className="ui-label">{text("Privacy & Data", "Privacidad y datos")}</p><span className="w-10" />
      </header>
      <div className="flex-1 overflow-y-auto px-6 mt-4">
        <div className="animate-fade-in-up">
          <div className="flex items-start gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
              <Shield size={18} className="text-gold-300" />
            </div>
            <div>
              <h2 className="font-serif text-2xl text-ivory-50">{text('PRIVACY & DATA', 'PRIVACIDAD Y DATOS')}</h2>
              <p className="text-ivory-500 text-sm mt-1 leading-relaxed">{text('Your data belongs to you.', 'Tus datos te pertenecen.')}</p>
            </div>
          </div>
          <div className="space-y-2 mb-4">
            {sections.map(s => (
              <button key={s.label} onClick={() => { vibrate(8); s.onClick(); }} className="premium-card p-4 flex items-center gap-3 text-left no-tap-highlight hover:border-gold-500/30 transition-all duration-300 group w-full">
                <div className="w-10 h-10 rounded-xl bg-ink-700/50 flex items-center justify-center shrink-0">
                  <s.icon size={17} className="text-ivory-400 group-hover:text-gold-300 transition-colors" />
                </div>
                <div className="flex-1">
                  <p className="text-ivory-100 font-medium text-sm">{s.label}</p>
                  <p className="text-ivory-600 text-xs">{s.desc}</p>
                </div>
              </button>
            ))}
          </div>
          <div className="flex items-start gap-2 mt-5 px-1">
            <Lock size={13} className="text-gold-400/60 shrink-0 mt-0.5" />
            <p className="text-ivory-600 text-xs leading-relaxed font-medium">{text('Your story belongs to you. AI serves. Scripture is the authority.', 'Tu historia te pertenece. La IA está para servir. La Escritura es la autoridad.')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function DataCategory({ icon: Icon, title, desc, visibility }: { icon: typeof Heart; title: string; desc: string; visibility: string }) {
  const { language } = useLanguage();
  return (
    <div className="premium-card p-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-ink-700/50 flex items-center justify-center shrink-0">
          <Icon size={16} className="text-ivory-400" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-ivory-100 font-medium text-sm">{title}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${visibility === 'PRIVATE' ? 'bg-sage-500/10 text-sage-400' : 'bg-clay-500/10 text-clay-400'}`}>{language === 'es' ? (visibility === 'PRIVATE' ? 'PRIVADO' : 'CÍRCULO') : visibility}</span>
          </div>
          <p className="text-ivory-500 text-xs leading-relaxed">{desc}</p>
        </div>
      </div>
    </div>
  );
}
