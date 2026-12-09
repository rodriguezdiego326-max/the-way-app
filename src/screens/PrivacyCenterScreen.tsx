import { useState, useCallback } from 'react';
import { X, Shield, Download, Trash2, Brain, Heart, BookOpen, Users, Church, BookHeart, Lock, AlertCircle, FileText, Mic } from 'lucide-react';
import { vibrate } from '@/lib/utils';
import { Browser } from '@capacitor/browser';
import { useLanguage } from '@/lib/i18n';
import { grantAiConsent, withdrawAiConsent, hasCurrentAiConsent } from '@/lib/aiConsent';
import { openPrivacyPolicy } from '@/lib/privacyConfig';
import AIProcessingConsentDialog from '@/components/AIProcessingConsentDialog';
import { exportUserData, deleteAccount } from '@/lib/productionEngine';
import { supabase } from '@/lib/supabase';
import { deliverDataExport, ExportFileError } from '@/lib/dataExportFile';
import DeleteAllMemoriesDialog from '@/components/DeleteAllMemoriesDialog';
import { sanitizeUserExport } from '@/lib/dataExportSanitizer';
import type { Profile } from '@/lib/types';

interface Props {
  profile: Profile;
  onBack: () => void;
  onProfileUpdate?: () => void;
}

type Section = 'main' | 'stores' | 'ai_data' | 'recording' | 'download' | 'delete';
type DownloadPhase = 'idle' | 'file' | 'share';

export default function PrivacyCenterScreen({ profile, onBack, onProfileUpdate }: Props) {
  const { language } = useLanguage();
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const confirmWord = es ? 'ELIMINAR' : 'DELETE';
  const [subscriptionLinkError, setSubscriptionLinkError] = useState(false);
  const openSubscriptions = async () => {
    setSubscriptionLinkError(false);
    try { await Browser.open({ url: 'https://apps.apple.com/account/subscriptions' }); }
    catch { setSubscriptionLinkError(true); }
  };
  const [section, setSection] = useState<Section>('main');
  const [aiConsentDialogOpen, setAiConsentDialogOpen] = useState(false);
  const [aiConsentBusy, setAiConsentBusy] = useState(false);
  const [aiConsentError, setAiConsentError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportData, setExportData] = useState<Record<string, unknown> | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [downloadPhase, setDownloadPhase] = useState<DownloadPhase>('idle');
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [deleteStep, setDeleteStep] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [memoryDialogOpen, setMemoryDialogOpen] = useState(false);

  const handleExport = useCallback(async () => {
    setExporting(true);
    setExportError(null);
    try {
      const data = await exportUserData(profile.id);
      setExportData(sanitizeUserExport(data));
      vibrate(10);
    } catch {
      setExportError('We could not prepare your export. Please try again.');
    } finally {
      setExporting(false);
    }
  }, [profile.id]);

  const handleDownload = async () => {
    if (!exportData || downloadPhase !== 'idle') return;
    setDownloadError(null);
    setDownloadPhase('file');
    vibrate(10);
    try {
      await deliverDataExport(exportData, setDownloadPhase);
    } catch (err) {
      setDownloadError(err instanceof ExportFileError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setDownloadPhase('idle');
    }
  };

  const handleDelete = async () => {
    if (deleteConfirm !== confirmWord || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    vibrate(20);
    const result = await deleteAccount(profile.id);
    if (!result.ok) {
      setDeleteError(result.message);
      setDeleting(false);
      return;
    }
    await supabase.auth.signOut({ scope: 'local' });
    localStorage.clear();
    window.location.reload();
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
    } catch (err) {
      setAiConsentError(err instanceof Error ? err.message : 'Could not withdraw your AI permission. Please try again.');
    } finally {
      setAiConsentBusy(false);
    }
  };

  const sections = [
    { icon: Shield, label: 'What SOLAPATH Stores', desc: 'Understand your data', onClick: () => setSection('stores') },
    { icon: FileText, label: 'Privacy Policy', desc: 'Read how SOLAPATH collects, uses, protects, and deletes data.', onClick: () => void openPrivacyPolicy() },
    { icon: Brain, label: 'AI & My Data', desc: 'How AI uses your context', onClick: () => setSection('ai_data') },
    { icon: Mic, label: 'Recording & Transcription', desc: 'How sermon audio, transcripts, and insights are handled', onClick: () => setSection('recording') },
    { icon: Download, label: 'Download My Data', desc: 'Export your data as JSON', onClick: () => setSection('download') },
    { icon: Trash2, label: text('Delete My Account', 'Eliminar mi cuenta'), desc: text('Permanently remove your data', 'Elimina tus datos permanentemente'), onClick: () => setSection('delete') },
  ];

  if (section === 'recording') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost"><X size={20} /></button>
          <p className="ui-label">Recording & Transcription</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-6">
            <section className="space-y-3">
              <p className="ui-label">Recording</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Why Recordings Exist</p>
                <p className="text-ivory-500 text-xs leading-relaxed">You can record a sermon with SOLAPATH to listen back later. Recording happens on your device.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Where Recordings Live</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Your original recordings stay on this device, excluded from device backups. They are never sent anywhere unless you choose to transcribe them.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">How to Delete</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Open a recording and choose Delete. This removes its audio, its transcript, and any Sermon Insights from this device. A discussion you already shared with a Circle stays there until you delete it in that Circle, and a Family discussion stays in your Family until you delete it there.</p>
              </div>
            </section>

            <section className="space-y-3">
              <p className="ui-label">Transcription</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Why Audio Is Sent</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Only when you tap Transcribe Sermon on a saved recording, SOLAPATH temporarily sends that one recording to create a written transcript. Live audio is never sent.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Who Processes It</p>
                <p className="text-ivory-500 text-xs leading-relaxed">A third-party AI transcription service converts the sermon audio into text.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">What It Is Used For</p>
                <p className="text-ivory-500 text-xs leading-relaxed">The audio is used only to create the transcript. It is not added to your SOLAPATH Memory and is not used for other features.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Temporary Audio</p>
                <p className="text-ivory-500 text-xs leading-relaxed">The audio copy uploaded for transcription is removed once processing finishes, is cancelled, or fails. Your original recording on this device is never changed.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Where the Transcript Lives</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Transcripts are saved on this device with the sermon. Deleting a transcript keeps the recording and removes its Sermon Insights; deleting a recording removes all three.</p>
              </div>
            </section>

            <section className="space-y-3">
              <p className="ui-label">Sermon Insights</p>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Created Only When You Ask</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Insights such as a summary, main points, scriptures mentioned, and reflection questions are created only when you tap Generate Sermon Insights. Nothing is created automatically.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">What Is Sent</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Only the text of that sermon's transcript is sent to a third-party AI service to create the insights. Audio is not sent again.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Where Insights Live</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Insights are saved on this device and are not used for Memory or Ask. They leave your device only if you choose to share a discussion with a Circle, and then only the parts you select. A Family discussion you save is kept in your private Family Profile and does not include your recording, transcript, or full Sermon Insights.</p>
              </div>
              <div className="premium-card p-4">
                <p className="text-ivory-100 font-medium text-sm mb-2">Not a Doctrinal Check</p>
                <p className="text-ivory-500 text-xs leading-relaxed">Insights are a study aid based on the transcript. They do not grade the teaching or check it for accuracy. Transcripts can contain errors, so compare them with the sermon when it matters.</p>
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
          <button onClick={() => setSection('main')} className="btn-ghost"><X size={20} /></button>
          <p className="ui-label">What SOLAPATH Stores</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-3">
            <DataCategory icon={Users} title="Account Information" desc="Your display name, life stage, season, preferred translation, theological depth, and onboarding settings." visibility="PRIVATE" />
            <DataCategory icon={Brain} title="What SOLAPATH Remembers" desc="Memories derived from your walks, prayers, reflections, and check-ins. You can view, disable, or delete all memories." visibility="PRIVATE" />
            <DataCategory icon={Heart} title="Prayers" desc="Your prayer requests, updates, and status. Prayers are private unless you explicitly share them in a Circle." visibility="PRIVATE" />
            <DataCategory icon={BookOpen} title="Ask SOLAPATH Conversations" desc="Your questions and AI responses. These are private and never shared with Circles, Church, or accountability partners." visibility="PRIVATE" />
            <DataCategory icon={Users} title="Family Records" desc="Family Walks, family prayers, children's questions, and parent reflections. Parent-controlled with heightened child privacy." visibility="PRIVATE" />
            <DataCategory icon={Heart} title="REACH Records" desc="People you're praying for and gospel conversation notes. Minimized third-party data — no addresses or phone numbers required." visibility="PRIVATE" />
            <DataCategory icon={Users} title="Circle Shared Records" desc="Prayers, reflections, and sermon discussions you choose to share within a Circle. Only visible to Circle members." visibility="CIRCLE" />
            <DataCategory icon={Church} title="Church Records" desc="Sermon notes and church-related reflections you create. Church admins cannot access your private data." visibility="PRIVATE" />
            <DataCategory icon={BookHeart} title="Legacy Records" desc="Your intentional permanent record — events, seasons, letters, milestones, testimony. Fully private unless you explicitly share." visibility="PRIVATE" />
          </div>
        </div>
      </div>
    );
  }

  if (section === 'ai_data') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost"><X size={20} /></button>
          <p className="ui-label">AI & My Data</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up space-y-3">
            <div className="premium-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-ivory-100 font-medium text-sm">Third-Party AI Processing</p>
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${hasCurrentAiConsent(profile) ? 'text-success border-success/40' : 'text-ivory-300 border-ivory-500/30'}`}>
                  {hasCurrentAiConsent(profile) ? 'Allowed' : 'Not Allowed'}
                </span>
              </div>
              <p className="text-ivory-500 text-xs leading-relaxed">SOLAPATH uses OpenAI to generate AI-assisted answers. When permission is enabled, your question and only the relevant personal context needed for the response may be sent to OpenAI.</p>
              <p className="text-ivory-500 text-xs leading-relaxed">Withdrawing permission does not automatically delete existing conversations or memories. You can delete those separately, or delete your account.</p>
              {aiConsentError && <p role="alert" className="text-error text-xs">{aiConsentError}</p>}
              {hasCurrentAiConsent(profile) ? (
                <button onClick={handleWithdrawAi} disabled={aiConsentBusy} className="btn-secondary w-full text-sm disabled:opacity-40">
                  {aiConsentBusy ? 'Withdrawing...' : 'Withdraw AI Permission'}
                </button>
              ) : (
                <button onClick={() => setAiConsentDialogOpen(true)} className="btn-primary w-full text-sm">
                  Allow AI Processing
                </button>
              )}
            </div>
            <AIProcessingConsentDialog
              open={aiConsentDialogOpen}
              onAllow={handleAllowAiFromPrivacy}
              onNotNow={() => setAiConsentDialogOpen(false)}
            />
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">When Personal Context Is Used</p>
              <p className="text-ivory-500 text-xs leading-relaxed">When you ask a question, SOLAPATH sends it to OpenAI, a third-party AI provider, to generate a response. If Memory is on, SOLAPATH may also include only the memories (life stage, season, goals) relevant to that response. Never your entire history.</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">When Theological RAG Is Used</p>
              <p className="text-ivory-500 text-xs leading-relaxed">For theological questions, SOLAPATH retrieves from a verified theological Library (creeds, confessions, catechisms, historic theologians). This is separate from your personal context. Retrieved theology is clearly labeled and cited.</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">How Memory Works</p>
              <p className="text-ivory-500 text-xs leading-relaxed">Memory is transparent and user-controlled. You can view every memory, disable memory entirely, delete individual memories, or delete all memories at once.</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">AI Is Not Divine Authority</p>
              <p className="text-ivory-500 text-xs leading-relaxed">AI assists with personalization, explanations, study support, organization, and reflection prompts. AI is not Scripture, divine revelation, a pastor, therapist, doctor, lawyer, or emergency service.</p>
            </div>
            <div className="premium-card p-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">Legacy Retrieval Is Separate</p>
              <p className="text-ivory-500 text-xs leading-relaxed">Your personal Legacy records are never mixed into the global theological Library. They remain distinct retrieval layers.</p>
            </div>
            <button
              onClick={async () => {
                vibrate(10);
                await supabase.from('profiles').update({ memory_enabled: !profile.memory_enabled }).eq('id', profile.id);
                window.location.reload();
              }}
              className="btn-secondary w-full text-sm"
            >
              {profile.memory_enabled ? 'Disable Memory' : 'Enable Memory'}
            </button>
            <button
              onClick={() => {
                vibrate(15);
                setMemoryDialogOpen(true);
              }}
              className="btn-secondary w-full text-sm text-error border-error/30"
            >
              <Trash2 size={14} /> Delete All Memories
            </button>
            <DeleteAllMemoriesDialog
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
          <button onClick={() => setSection('main')} className="btn-ghost"><X size={20} /></button>
          <p className="ui-label">Download My Data</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up">
            <div className="premium-card p-5 mb-4">
              <p className="text-ivory-100 font-medium text-sm mb-2">Export Your Data</p>
              <p className="text-ivory-500 text-xs leading-relaxed mb-4">Download all your data as a structured JSON file. This includes your profile, memories, prayers, reflections, Family records, REACH records, sermon notes, and all Legacy records. It does not include other users' private data.</p>
              {!exportData && (
                <>
                  {exportError && <p className="text-error text-xs mb-3">{exportError}</p>}
                  <button onClick={handleExport} disabled={exporting} className="btn-primary w-full">
                    <Download size={16} /> {exporting ? 'Preparing Export...' : exportError ? 'Try Again' : 'Request Data Export'}
                  </button>
                </>
              )}
              {exportData && (
                <>
                  <div className="premium-card p-3 mb-3 bg-sage-500/5 border-sage-500/20">
                    <p className="text-sage-300 text-xs font-medium">Export ready</p>
                    <p className="text-ivory-500 text-xs mt-1">Your data is ready to download</p>
                  </div>
                  <button onClick={handleDownload} disabled={downloadPhase !== 'idle'} className="btn-primary w-full disabled:opacity-60">
                    <Download size={16} />{' '}
                    {downloadPhase === 'file' ? 'Preparing file…' : downloadPhase === 'share' ? 'Opening Share Sheet…' : 'Download JSON File'}
                  </button>
                  {downloadError && <p className="text-error text-xs mt-3">{downloadError}</p>}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'delete') {
    return (
      <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
        <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
          <button onClick={() => setSection('main')} className="btn-ghost"><X size={20} /></button>
          <p className="ui-label">{text("Delete My Account", "Eliminar mi cuenta")}</p><span className="w-10" />
        </header>
        <div className="flex-1 overflow-y-auto px-6 mt-4">
          <div className="animate-fade-in-up">
            {deleteStep === 0 && (
              <div className="premium-card p-5 border-error/20">
                <div className="flex items-center gap-2 mb-3">
                  <AlertCircle size={18} className="text-error" />
                  <p className="text-error text-sm font-medium">{text("This is permanent.", "Esta acción es permanente.")}</p>
                </div>
                <p className="text-ivory-400 text-xs leading-relaxed mb-4">{text("Deleting your account will permanently delete the following from our servers:", "Al eliminar tu cuenta, se eliminarán permanentemente de nuestros servidores los siguientes datos:")}</p>
                <ul className="space-y-1 mb-4">
                  {(es ? ['Tu perfil y configuración', 'Todos los recuerdos', 'Todas las oraciones y actualizaciones', 'Todas las conversaciones de Pregunta a SOLAPATH', 'Todos tus registros y caminatas familiares', 'Todos tus registros de ALCANCE', 'Todas tus notas de sermones', 'Todos tus registros de Legado, cartas, etapas, hitos y testimonio', 'Membresías de círculos y contenido compartido que creaste'] : ['Your profile and settings', 'All memories', 'All prayers and updates', 'All Ask SOLAPATH conversations', 'All Family records and walks', 'All REACH records', 'All sermon notes', 'All Legacy records, letters, seasons, milestones, and testimony', 'Circle memberships and shared content you created']).map(item => (
                    <li key={item} className="text-ivory-500 text-xs flex items-start gap-2"><span className="text-error mt-0.5">•</span> {item}</li>
                  ))}
                </ul>
                <div className="premium-card p-3 mb-4 bg-ink-800/30">
                  <p className="text-ivory-500 text-xs leading-relaxed">{text("A minimal deletion audit record is retained. If you have made purchases, limited billing records may also need to be retained for applicable legal, fraud prevention or dispute purposes. See our privacy policy.", "Se conserva un registro mínimo de auditoría de la eliminación. Si has realizado compras, también puede ser necesario conservar registros limitados de facturación por motivos legales, de prevención de fraude o de resolución de disputas. Consulta nuestra política de privacidad.")}</p>
                </div>
                <div className="premium-card p-3 mb-4 space-y-2">
                  <p className="text-ivory-200 text-sm font-medium">{text('Apple subscriptions', 'Suscripciones de Apple')}</p>
                  <p className="text-ivory-400 text-xs leading-relaxed">{text('Deleting your SOLAPATH account does not cancel an Apple subscription. Cancel through Apple to avoid future renewal charges. You can continue deleting your account without cancelling or waiting for expiration.', 'Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple. Cancélala con Apple para evitar futuros cobros de renovación. Puedes continuar con la eliminación de tu cuenta sin cancelar la suscripción ni esperar a que venza.')}</p>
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
                <p className="text-ivory-100 font-medium text-sm mb-2">{text("Type DELETE to confirm", "Escribe ELIMINAR para confirmar")}</p>
                <p className="text-ivory-500 text-xs leading-relaxed mb-3">{text("This is your final warning. Type DELETE below to permanently delete your account and personal data, subject to the retention described above.", "Esta es la advertencia final. Escribe ELIMINAR para eliminar permanentemente tu cuenta y tus datos personales, con las excepciones de conservación indicadas anteriormente.")}</p>
                <input
                  value={deleteConfirm}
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
                  <button onClick={() => { setDeleteStep(0); setDeleteConfirm(''); setDeleteError(null); }} className="btn-secondary">{text("Cancel", "Cancelar")}</button>
                </div>
                {deleteError && <p role="alert" className="text-error text-xs leading-relaxed mt-3">{deleteError}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button onClick={onBack} className="btn-ghost"><X size={20} /></button>
        <p className="ui-label">Privacy & Data</p><span className="w-10" />
      </header>
      <div className="flex-1 overflow-y-auto px-6 mt-4">
        <div className="animate-fade-in-up">
          <div className="flex items-start gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
              <Shield size={18} className="text-gold-300" />
            </div>
            <div>
              <h2 className="font-serif text-2xl text-ivory-50">PRIVACY & DATA</h2>
              <p className="text-ivory-500 text-sm mt-1 leading-relaxed">Your data belongs to you.</p>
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
            <p className="text-ivory-600 text-xs leading-relaxed font-medium">PRIVATE MEANS PRIVATE. THE USER OWNS THEIR STORY. AI IS THE SERVANT. SCRIPTURE IS THE AUTHORITY.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function DataCategory({ icon: Icon, title, desc, visibility }: { icon: typeof Heart; title: string; desc: string; visibility: string }) {
  return (
    <div className="premium-card p-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-ink-700/50 flex items-center justify-center shrink-0">
          <Icon size={16} className="text-ivory-400" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-ivory-100 font-medium text-sm">{title}</p>
            <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${visibility === 'PRIVATE' ? 'bg-sage-500/10 text-sage-400' : 'bg-clay-500/10 text-clay-400'}`}>{visibility}</span>
          </div>
          <p className="text-ivory-500 text-xs leading-relaxed">{desc}</p>
        </div>
      </div>
    </div>
  );
}
