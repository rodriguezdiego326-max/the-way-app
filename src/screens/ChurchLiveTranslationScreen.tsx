import CommunityReportAction from '@/components/CommunityReportAction';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Cable, Check, Copy, Headphones, Languages, Mic, Radio, ShieldCheck, Square, Volume2, X } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { vibrate } from '@/lib/utils';
import type { ChurchMembership } from '@/lib/togetherTypes';
import { isVerifiedChurchLeadership } from '@/lib/togetherTypes';
import { getChurch, getChurchMembershipForChurch } from '@/lib/churchEngine';
import {
  getAppAdminRole,
  getChurchLiveFeedCredentials,
  getChurchLiveTranslationSettings,
  provisionChurchLiveFeed,
  checkChurchEncoderHealth,
  type ChurchLiveFeedCredentials,
  type ChurchLiveInputType,
  type ChurchLiveLanguage,
  type ChurchLiveTranslationSettings,
} from '@/lib/churchLiveTranslationEngine';
import {
  startChurchLiveListener,
  stopLocalChurchTranslation,
  type ChurchLiveListenerSession,
  type ChurchLiveListenerState,
} from '@/lib/churchLiveListener';
import ChurchAudioPairPanel from '@/components/ChurchAudioPairPanel';
import ChurchEncoderGuide from '@/components/ChurchEncoderGuide';
import CustomEncoderKeyPanel from '@/components/CustomEncoderKeyPanel';
import type { EncoderHealth } from '../../shared/churchEncoderHealth';

interface Props {
  profileId: string;
  churchId: string | null;
  onBack: () => void;
  onOpenMicrophoneTranslator: () => void;
}

function statusLabel(status: ChurchLiveTranslationSettings['provider_status'] | undefined) {
  switch (status) {
    case 'ready': return 'Ready';
    case 'live': return 'Live';
    case 'offline': return 'Offline';
    case 'provisioning': return 'Connecting';
    case 'error': return 'Needs attention';
    default: return 'Not connected';
  }
}

function selectedButton(selected: boolean) {
  return 'rounded-xl border px-3 py-3 text-xs font-medium ' + (
    selected
      ? 'border-gold-500/50 bg-gold-500/10 text-ivory-50'
      : 'border-ink-700/50 bg-ink-800/30 text-ivory-500'
  );
}

export default function ChurchLiveTranslationScreen({
  profileId,
  churchId,
  onBack,
  onOpenMicrophoneTranslator,
}: Props) {
  const { t, language } = useLanguage();
  const tr = (en:string,es:string) => language === 'es' ? es : en;
  const [encoderHealth,setEncoderHealth] = useState<EncoderHealth|'checking'|'unchecked'>('unchecked');
  const [showStreamKey,setShowStreamKey] = useState(false);
  const healthGeneration = useRef(0);
  const healthRequest = useRef<number|null>(null);
  const [churchName, setChurchName] = useState<string | null>(null);
  const [membership, setMembership] = useState<ChurchMembership | null>(null);
  const [appAdminRole, setAppAdminRole] = useState<string | null>(null);
  const [settings, setSettings] = useState<ChurchLiveTranslationSettings | null>(null);
  const [credentials, setCredentials] = useState<ChurchLiveFeedCredentials | null>(null);
  const [inputType, setInputType] = useState<ChurchLiveInputType>('rtmp');
  const [sourceLanguage, setSourceLanguage] = useState<ChurchLiveLanguage>('en');
  const [targetLanguage, setTargetLanguage] = useState<ChurchLiveLanguage>('es');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'server' | 'key' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listenerState, setListenerState] = useState<ChurchLiveListenerState>('closed');
  const [listenerError, setListenerError] = useState<string | null>(null);
  const [needsAudioStart, setNeedsAudioStart] = useState(false);
  const [sourceTranscript, setSourceTranscript] = useState('');
  const [translatedTranscript, setTranslatedTranscript] = useState('');
  const [connectionMode, setConnectionMode] = useState<'equipment' | 'pair'>('equipment');
  const listenerSessionRef = useRef<ChurchLiveListenerSession | null>(null);
  const listenerGeneration = useRef(0);

  const isLeadership = isVerifiedChurchLeadership(membership?.verified_church_role);
  const isAppOwner = appAdminRole === 'APP_OWNER';
  const canManageFeed = isLeadership || isAppOwner;
  const directFeedAvailable = !!settings?.enabled && ['ready', 'live', 'offline'].includes(settings.provider_status);
  const feedAvailable = directFeedAvailable;

  const directionLabel = useMemo(
    () => sourceLanguage === 'en'
      ? t('English') + ' → ' + t('Spanish')
      : t('Spanish') + ' → ' + t('English'),
    [sourceLanguage, t],
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!churchId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setMembership(null);
      setAppAdminRole(null);
      setSettings(null);
      setCredentials(null);
      const [church, member, next, adminRole] = await Promise.all([
        getChurch(churchId),
        getChurchMembershipForChurch(profileId, churchId),
        getChurchLiveTranslationSettings(churchId),
        getAppAdminRole(),
      ]);
      if (cancelled) return;

      const canManage = isVerifiedChurchLeadership(member?.verified_church_role)
        || adminRole === 'APP_OWNER';

      setChurchName(church?.name ?? null);
      setMembership(member);
      setAppAdminRole(adminRole);
      setSettings(next);

      if (next) {
        setInputType(next.input_type);
        setSourceLanguage(next.source_language);
        setTargetLanguage(next.target_language);
      }

      if (canManage && next && ['ready', 'live', 'offline'].includes(next.provider_status)) {
        const saved = await getChurchLiveFeedCredentials(churchId);
        if (!cancelled) { setCredentials(saved); if (saved) setInputType(saved.inputType); }
      }

      if (!cancelled) setLoading(false);
    }

    void load();
    return () => { cancelled = true; };
  }, [churchId, profileId]);

  useEffect(() => {
    const invalidate = () => { listenerGeneration.current++; };
    return () => {
      invalidate();
      const activeSession = listenerSessionRef.current;
      listenerSessionRef.current = null;
      if (activeSession) void activeSession.stop();
    };
  }, [churchId, profileId]);

  useEffect(() => {
    healthGeneration.current++;
    healthRequest.current = null;
    setEncoderHealth('unchecked');
    setShowStreamKey(false);
    return () => { healthGeneration.current++; healthRequest.current = null; };
  }, [churchId,profileId,connectionMode]);

  const refreshEncoderHealth = useCallback(async (showChecking = true) => {
    if (!churchId || connectionMode !== 'equipment' || healthRequest.current !== null) return;
    const gen = ++healthGeneration.current;
    healthRequest.current = gen;
    if (showChecking) setEncoderHealth('checking');
    try {
      const health = await checkChurchEncoderHealth(churchId);
      if (gen === healthGeneration.current) setEncoderHealth(health);
    } finally {
      if (healthRequest.current === gen) healthRequest.current = null;
    }
  }, [churchId,connectionMode]);

  // Status queries inspect provider metadata only; the encoder pushes media.
  // One initial check for members, periodic visible checks for technicians.
  // Do not allocate ingress, dispatch agents or pull media from this effect.
  useEffect(() => {
    if (!churchId || loading || busy || !settings?.enabled || connectionMode !== 'equipment') return;
    void refreshEncoderHealth();
    if (!canManageFeed) return;
    const refreshVisible = () => { if (!document.hidden) void refreshEncoderHealth(false); };
    const interval = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange',refreshVisible);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange',refreshVisible); };
  }, [churchId,profileId,loading,busy,settings?.enabled,connectionMode,canManageFeed,refreshEncoderHealth]);

  function selectDirection(source: ChurchLiveLanguage) {
    setSourceLanguage(source);
    setTargetLanguage(source === 'en' ? 'es' : 'en');
  }

  async function handleProvision() {
    if (!churchId || !canManageFeed || busy) return;
    vibrate(10);
    setBusy(true);
    setError(null);
    setCredentials(null);
    healthGeneration.current++;
    healthRequest.current=null;
    setEncoderHealth('unchecked');
    setShowStreamKey(false);

    try {
    const result = await provisionChurchLiveFeed(
      churchId,
      inputType,
      sourceLanguage,
      targetLanguage,
    );

    const refreshed = await getChurchLiveTranslationSettings(churchId);
    setSettings(refreshed);
    setBusy(false);

    if (result.error || !result.credentials) {
      if (refreshed?.provider_status === 'not_connected') {
        setError(t('LiveKit still needs to be connected to SOLAPATH before encoder credentials can be created.'));
      } else {
        setError(t('The church live feed could not be prepared. Please try again.'));
      }
      return;
    }

    setCredentials(result.credentials);
    setInputType(result.credentials.inputType);
    } catch {
      setError(tr('Feed preparation could not be confirmed. Reopen this screen to check saved credentials before retrying.','No se pudo confirmar la preparación. Vuelve a abrir esta pantalla para verificar las credenciales guardadas antes de reintentar.'));
    } finally { setBusy(false); }
  }

  async function copyValue(kind: 'server' | 'key', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setError(t('Could not copy this value. Press and hold to copy it manually.'));
    }
  }

  async function handleStartListening() {
    if (!churchId || !feedAvailable || listenerSessionRef.current || listenerState !== 'closed') return;

    vibrate(10);
    setListenerError(null);
    setSourceTranscript('');
    setTranslatedTranscript('');
    setNeedsAudioStart(false);
    setListenerState('connecting');
    const generation = ++listenerGeneration.current;
    const current = () => generation === listenerGeneration.current;

    const callbacks = {
      onStateChange: (state: ChurchLiveListenerState) => { if (current()) setListenerState(state); },
      onSourceTranscript: (text: string) => { if (current()) setSourceTranscript(text); },
      onTranslationTranscript: (text: string) => { if (current()) setTranslatedTranscript(text); },
      onNeedsAudioStart: (needed: boolean) => { if (current()) setNeedsAudioStart(needed); },
      onError: (message: string) => { if (current()) setListenerError(t(message)); },
    };

    try {
      const session = await startChurchLiveListener(churchId, callbacks);
      if (!current()) { await session.stop(); return; }
      listenerSessionRef.current = session;
    } catch {
      if (!current()) return;
      listenerSessionRef.current = null;
      setListenerState('closed');
      setListenerError(t('Could not connect to the church translation feed.'));
    }
  }

  async function handleStopListening() {
    listenerGeneration.current++;
    const session = listenerSessionRef.current;
    listenerSessionRef.current = null;
    if (session) await session.stop().catch(() => undefined);
    setListenerState('closed');
    setNeedsAudioStart(false);
  }

  async function handleResumeAudio() {
    const session = listenerSessionRef.current;
    if (!session) return;
    try {
      await session.startAudio();
      setNeedsAudioStart(false);
    } catch {
      setListenerError(t('The translated audio needs another tap to play on this device.'));
    }
  }

  const healthCopy:Record<EncoderHealth|'checking'|'unchecked',string> = {
    not_configured:tr('No direct encoder configured','No hay codificador directo configurado'),
    waiting:tr('Waiting for encoder output','Esperando la salida del codificador'),
    buffering:tr('Encoder connecting…','Conectando el codificador…'),
    audio_track:tr('Source audio track detected','Pista de audio de origen detectada'),
    no_audio:tr('Encoder connected, no active source audio track detected','Codificador conectado, no se detecta una pista de audio de origen activa'),
    unavailable:tr('Could not verify source audio. Refresh status.','No se pudo verificar el audio. Actualiza el estado.'),
    checking:tr('Checking direct audio…','Verificando el audio directo…'),
    unchecked:tr('Audio not yet verified','Audio aún no verificado'),
  };
  const displayedFeedStatus = listenerError ? t('Needs attention') : connectionMode==='equipment' ? healthCopy[encoderHealth] : t(statusLabel(settings?.provider_status));

  const statusDot = listenerError
    ? 'bg-error'
    : encoderHealth === 'audio_track'
      ? 'bg-sage-400'
      : encoderHealth === 'buffering' || encoderHealth === 'checking'
        ? 'bg-gold-400 animate-pulse'
        : 'bg-ivory-700';

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col text-ivory-100">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button onClick={onBack} className="btn-ghost" aria-label={t('Close')}>
          <X size={20} />
        </button>
        <p className="ui-label">{t('Live Sermon Translation')}</p>
        <span className="w-8" />
      </header>

      <div className="flex-1 overflow-y-auto px-6 mt-4">
        <div className="animate-fade-in-up">
          <div className="premium-card p-6 mb-4">
            <div className="w-12 h-12 rounded-full bg-gold-500/10 border border-gold-500/20 flex items-center justify-center mb-4">
              <Radio size={21} className="text-gold-300" />
            </div>
            <h2 className="font-serif text-2xl text-ivory-50 mb-2">{t('Church Live Feed')}</h2>
            <CommunityReportAction surface="church" kind="live" />
            <p className="text-ivory-400 text-sm leading-relaxed">
              {tr('Send live audio from your church equipment directly to SOLAPATH. No public livestream link is needed.','Envía audio en vivo desde el equipo de tu iglesia directamente a SOLAPATH. No necesitas un enlace de transmisión pública.')}
            </p>
            {churchName && <p className="text-gold-300 text-xs mt-3">{churchName}</p>}
          </div>

          {!churchId ? (
            <div className="premium-card p-5 mb-4">
              <p className="text-ivory-300 text-sm">{t('Connect a church first to use Church Live Feed.')}</p>
            </div>
          ) : loading ? (
            <div className="premium-card p-5 mb-4">
              <p className="text-ivory-500 text-sm">{t('Loading church live feed...')}</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4" role="group" aria-label={t('Connection method')}>
                <button type="button" aria-pressed={connectionMode==='equipment'} className={selectedButton(connectionMode === 'equipment')} onClick={() => setConnectionMode('equipment')}>{tr('Send audio from encoder','Enviar audio desde el codificador')}</button>
                <button type="button" aria-pressed={connectionMode==='pair'} className={selectedButton(connectionMode === 'pair')} onClick={() => { void handleStopListening(); setConnectionMode('pair'); }}>{tr('Send audio from computer / mixer','Enviar audio desde computadora / consola')}</button>
              </div>
              {connectionMode === 'pair' ? <ChurchAudioPairPanel key={churchId} churchId={churchId} /> : <>
              <div className="premium-card p-5 mb-4">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div>
                    <p className="ui-label">{t('Church Feed Status')}</p>
                    <p role="status" className="text-ivory-100 text-sm mt-1">{displayedFeedStatus}</p>
                  </div>
                  <span className={'w-3 h-3 rounded-full ' + statusDot} />
                </div>
                <div className="flex items-center gap-2 text-xs text-ivory-500">
                  <Languages size={13} className="text-gold-300" />
                  <span>
                    {settings
                      ? settings.source_language === 'en'
                        ? t('English') + ' → ' + t('Spanish')
                        : t('Spanish') + ' → ' + t('English')
                      : directionLabel}
                  </span>
                </div>

                <div className="rounded-xl border border-ink-700/40 p-3 mt-4">
                  <p className="text-sm text-ivory-200">{tr('Incoming encoder audio','Audio entrante del codificador')}</p>
                  <p className="text-xs text-ivory-500 mt-1">{tr('A detected audio track does not confirm audible speech or translated playback. Test with headphones.','Una pista detectada no confirma voz audible ni reproducción traducida. Prueba con auriculares.')}</p>
                  <button type="button" className="btn-secondary w-full mt-3 text-xs" disabled={encoderHealth==='checking'||busy||!churchId} onClick={()=>void refreshEncoderHealth()}>{tr('Check direct audio connection','Verificar conexión de audio directo')}</button>
                </div>
                {feedAvailable ? (
                  <div className="rounded-xl border border-gold-500/20 bg-gold-500/5 p-4 mt-4">
                    <div className="flex items-center gap-2">
                      <Headphones size={15} className="text-gold-300" />
                      <p className="text-gold-200 text-sm font-medium">
                        {listenerError
                          ? t('Translation service unavailable')
                          : listenerState === 'connecting'
                            ? t('Connecting to church feed...')
                            : listenerState === 'waiting'
                              ? t('Waiting for sermon audio...')
                              : listenerState === 'listening'
                                ? t('Translated audio is live')
                                : t('Church feed prepared')}
                      </p>
                    </div>
                    <p className="text-ivory-500 text-xs mt-2 leading-relaxed">
                      {t('Listen to the translated sermon from your church’s clean audio feed. Your microphone stays off.')}
                    </p>

                    {listenerError && (
                      <div className="flex items-start gap-2 mt-3">
                        <AlertCircle size={14} className="text-clay-400 shrink-0 mt-0.5" />
                        <p className="text-clay-300 text-xs leading-relaxed">{listenerError}</p>
                      </div>
                    )}

                    <div className="mt-4">
                      {listenerState === 'closed' ? (
                        <button
                          type="button"
                          className="btn-primary w-full"
                          onClick={() => void handleStartListening()}
                        >
                          <Headphones size={16} /> {t('Listen to Translation')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary w-full"
                          onClick={() => void handleStopListening()}
                        >
                          <Square size={14} /> {
                            listenerState === 'connecting'
                              ? t('Cancel connection')
                              : t('Stop Listening')
                          }
                        </button>
                      )}
                    </div>

                    {needsAudioStart && (
                      <button
                        type="button"
                        className="btn-primary w-full mt-2"
                        onClick={() => void handleResumeAudio()}
                      >
                        <Volume2 size={16} /> {t('Start Translated Audio')}
                      </button>
                    )}

                    {listenerState !== 'closed' && (
                      <div className="mt-5 grid gap-3">
                        <div className="rounded-xl border border-ink-700/40 bg-ink-900/40 p-4">
                          <p className="ui-label mb-2">{t('Original Sermon')}</p>
                          <p className="text-ivory-300 text-sm leading-relaxed whitespace-pre-wrap">
                            {sourceTranscript || t('Waiting for the pastor to begin speaking...')}
                          </p>
                        </div>
                        <div className="rounded-xl border border-gold-500/20 bg-gold-500/5 p-4">
                          <p className="ui-label mb-2">{t('Translated Sermon')}</p>
                          <p className="text-ivory-100 text-sm leading-relaxed whitespace-pre-wrap">
                            {translatedTranscript || t('Waiting for translation...')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-ivory-600 text-xs mt-4 leading-relaxed">
                    {t('Your church has not connected a clean sermon feed yet. You can still use the microphone translator below.')}
                  </p>
                )}
              </div>

              {canManageFeed && (
                <div className="premium-card p-5 mb-4 border-gold-500/20">
                  <div className="flex items-center gap-2 mb-2">
                    <ShieldCheck size={16} className="text-gold-300" />
                    <p className="ui-label">{t('Church Live Feed Setup')}</p>
                  </div>
                  <p className="text-ivory-500 text-xs leading-relaxed mb-4">
                    {t(isAppOwner
                      ? 'SOLAPATH App Owner access is active for development. Your church membership remains unchanged.'
                      : 'Authorized church leaders can connect compatible hardware, streaming software or a restreaming service. Stream keys stay private.')}
                  </p>

                  {churchId === 'b2317dd2-ab8a-407c-8dbb-1b38ca67593c' && <CustomEncoderKeyPanel key={churchId + ':' + profileId} churchId={churchId} />}
                  <ChurchEncoderGuide inputType={inputType} onPair={()=>{void handleStopListening();setConnectionMode('pair');}}/>
                  <p className="ui-label mb-2">{t('Encoder Type')}</p>
                  <div className="grid grid-cols-2 gap-2 mb-4">
                    {(['rtmp', 'whip'] as ChurchLiveInputType[]).map((type) => (
                      <button
                        type="button"
                        key={type}
                        disabled={busy || (!!credentials && credentials.inputType !== type)}
                        onClick={() => setInputType(type)}
                        className={selectedButton(inputType === type)}
                      >
                        {type.toUpperCase()}
                      </button>
                    ))}
                  </div>

                  {credentials && <p className="text-xs text-ivory-500 mb-4">{t('This church already has encoder credentials. Its existing connection type is retained.')}</p>}
                  <p className="ui-label mb-2">{t('Translation Direction')}</p>
                  <div className="grid grid-cols-2 gap-2 mb-4">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => selectDirection('en')}
                      className={selectedButton(sourceLanguage === 'en')}
                    >
                      {t('English')} → {t('Spanish')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => selectDirection('es')}
                      className={selectedButton(sourceLanguage === 'es')}
                    >
                      {t('Spanish')} → {t('English')}
                    </button>
                  </div>

                  {error && (
                    <div className="flex items-start gap-2 mb-4">
                      <AlertCircle size={14} className="text-clay-400 shrink-0 mt-0.5" />
                      <p className="text-clay-300 text-xs leading-relaxed">{error}</p>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleProvision()}
                    className="btn-primary w-full disabled:opacity-40"
                  >
                    <Cable size={16} /> {busy ? t('Preparing...') : credentials ? tr('Update translation direction','Actualizar dirección de traducción') : tr('Create SOLAPATH destination','Crear destino de SOLAPATH')}
                  </button>

                  {credentials && (
                    <div className="mt-5 pt-5 border-t border-ink-700/40">
                      <p className="text-sage-300 text-xs font-medium mb-3">{t('Encoder credentials ready')}</p>

                      <p className="ui-label mb-1">{tr('SOLAPATH receiving server URL','URL del servidor receptor de SOLAPATH')}</p>
                      <div className="flex gap-2 mb-3">
                        <input readOnly value={credentials.serverUrl} className="input-field flex-1 text-xs" />
                        <button type="button" className="btn-secondary px-3" onClick={() => void copyValue('server', credentials.serverUrl)}>
                          {copied === 'server' ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                      </div>

                      {credentials.streamKey && (
                        <>
                          <p className="ui-label mb-1">{tr('SOLAPATH stream key','Clave de transmisión de SOLAPATH')}</p>
                          <div className="flex gap-2">
                            <input readOnly type={showStreamKey?'text':'password'} autoComplete="off" aria-label={t('Stream Key')} value={credentials.streamKey} className="input-field flex-1 min-w-0 text-xs" />
                            <button type="button" className="btn-secondary px-3 text-xs" aria-pressed={showStreamKey} onClick={()=>setShowStreamKey(v=>!v)}>{showStreamKey?tr('Hide','Ocultar'):tr('Show','Mostrar')}</button>
                            <button type="button" className="btn-secondary px-3" onClick={() => void copyValue('key', credentials.streamKey || '')}>
                              {copied === 'key' ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                          </div>
                        </>
                      )}

                      <p className="text-ivory-400 text-xs mt-3">{tr('These credentials belong to SOLAPATH. Keep them private. Configure the encoder, start the output, then check direct audio connection above.','Estas credenciales pertenecen a SOLAPATH. Mantenlas privadas. Configura el codificador, inicia la salida y verifica arriba la conexión de audio directo.')}</p>
                      <p className="text-ivory-600 text-[11px] mt-3 leading-relaxed">
                        {t('For RTMP, enter the Server URL and Stream Key in your encoder or restreaming service. For WHIP, use the endpoint and token fields required by your compatible sender.')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              </>}
              <div className="premium-card p-5 mb-4">
                <p className="ui-label mb-2">{t('Fallback')}</p>
                <p className="text-ivory-500 text-xs leading-relaxed mb-4">
                  {t('Use the phone microphone when your church does not have a direct feed available.')}
                </p>
                <button type="button" onClick={() => { listenerGeneration.current++; void stopLocalChurchTranslation().then(onOpenMicrophoneTranslator); }} className="btn-secondary w-full">
                  <Mic size={16} /> {t('Use My Microphone')}
                </button>
              </div>

              <div className="premium-card p-5 mb-8">
                <p className="ui-label mb-2">{t('How it works')}</p>
                <p className="text-ivory-500 text-xs leading-relaxed">
                  {tr('Your encoder initiates the connection to SOLAPATH using its receiving URL and key. The computer audio sender also pushes audio directly. SOLAPATH does not fetch a public livestream in this setup.','Tu codificador inicia la conexión con SOLAPATH usando su URL y clave de recepción. El emisor de audio de la computadora también envía audio directamente. SOLAPATH no obtiene una transmisión pública en esta configuración.')}
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
