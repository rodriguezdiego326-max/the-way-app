import { useEffect, useState } from 'react';
import { X, Mic, ChevronRight, AudioLines, Languages } from 'lucide-react';
import { vibrate, formatDate, formatDuration } from '@/lib/utils';
import { LoadingState, ErrorState } from '@/components/States';
import { listSermonRecordings, type SermonRecordingMeta } from '@/lib/sermonRecordingStore';
import { recoverSermonCaptures } from '@/lib/sermonCaptureRecovery';
import { supabase } from '@/lib/supabase';
import { isSermonRecorderAvailable } from '@/lib/sermonRecorderNative';
import type { Profile } from '@/lib/types';
import { useLanguage } from '@/lib/i18n';

interface Props {
  profile: Profile;
  onBack: () => void;
  onRecord: () => void;
  onLiveTranslate: () => void;
  onOpenRecording: (recordingId: string) => void;
}

export default function SermonAssistantScreen({ profile, onBack, onRecord, onLiveTranslate, onOpenRecording }: Props) {
  const { t } = useLanguage();
  const recorderAvailable = isSermonRecorderAvailable();
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<SermonRecordingMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadedOwner(null);
    setLoading(true);
    setError(null);
    setUnresolved(0);
    const stillOwner = async () => {
      const result = await supabase.auth.getSession();
      return !cancelled && !result.error && result.data.session?.user.id === profile.id;
    };
    (async () => {
      if (!await stillOwner()) throw new Error('Recording owner changed');
      if (recorderAvailable) {
        const recovery = await recoverSermonCaptures(profile.id, stillOwner);
        if (!cancelled) setUnresolved(recovery.unresolved);
      }
      const rows = await listSermonRecordings(profile.id);
      if (!await stillOwner()) throw new Error('Recording owner changed');
      return rows;
    })()
      .then((rows) => { if (!cancelled) { setRecordings(rows); setLoadedOwner(profile.id); } })
      .catch(() => { if (!cancelled) { setError(t('Could not load your saved recordings on this device.')); setLoadedOwner(profile.id); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [profile.id, t, recorderAvailable]);

  return (
    <div className="app-container bg-ink-950 bg-parchment min-h-screen pb-28 flex flex-col">
      <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
        <button onClick={onBack} className="btn-ghost"><X size={20} /></button>
        <p className="ui-label">{t('Sermon Assistant')}</p>
        <span className="w-8" />
      </header>

      <div className="flex-1 overflow-y-auto px-6 mt-4">
        <div className="animate-fade-in-up">
          <div className="premium-card p-6 mb-6">
            <div className="w-12 h-12 rounded-full bg-gold-500/10 border border-gold-500/20 flex items-center justify-center mb-4">
              <AudioLines size={20} className="text-gold-300" />
            </div>
            <h2 className="font-serif text-2xl text-ivory-50 leading-tight mb-2">{t('Sermon Assistant')}</h2>
            <p className="text-ivory-400 text-sm leading-relaxed mb-5">
              {t('Record a sermon while you listen. Your recording stays under your control.')}
            </p>
            <button
              onClick={() => { if (recorderAvailable) { vibrate(10); onRecord(); } }}
              disabled={!recorderAvailable}
              className="btn-primary w-full disabled:opacity-40"
            >
              <Mic size={16} /> {recorderAvailable ? t('Record Sermon') : t('Recording unavailable on Android')}
            </button>
            <p className="text-ivory-600 text-xs leading-relaxed mt-4">
              {recorderAvailable
                ? t('Transcription and sermon insights will be added after recording is complete.')
                : t('The Android app is enabled for testing now. Native sermon recording remains iPhone-only until the Android recorder is added.')}
            </p>
          </div>

          <div className="premium-card p-6 mb-6">
            <div className="w-12 h-12 rounded-full bg-gold-500/10 border border-gold-500/20 flex items-center justify-center mb-4">
              <Languages size={20} className="text-gold-300" />
            </div>
            <h3 className="font-serif text-2xl text-ivory-50 leading-tight mb-2">{t('Live Sermon Translator')}</h3>
            <p className="text-ivory-400 text-sm leading-relaxed mb-5">
              {t('Translate a sermon live between English and Spanish with on-screen captions and optional translated audio.')}
            </p>
            <button
              onClick={() => { vibrate(10); onLiveTranslate(); }}
              className="btn-secondary w-full"
            >
              <Languages size={16} /> {t('Open Live Translator')}
            </button>
          </div>

          <p className="ui-label mb-3">{t('Saved Recordings')}</p>

          {loadedOwner === profile.id && !loading && !error && unresolved > 0 && (
            <div className="premium-card p-4 mb-4 text-sm text-ivory-300">{t('An interrupted recording could not be recovered. Any remaining audio has been preserved on this device.')}</div>
          )}
          {(loading || loadedOwner !== profile.id) && <LoadingState message={t('Loading recordings...')} />}
          {loadedOwner === profile.id && !loading && error && <ErrorState message={error} />}
          {loadedOwner === profile.id && !loading && !error && recordings.length === 0 && (
            <div className="premium-card p-5 mb-6">
              <p className="text-ivory-400 text-sm leading-relaxed">
                {t('No recordings yet. Sermons you record stay on this device until you choose to delete them.')}
              </p>
            </div>
          )}
          {loadedOwner === profile.id && !loading && !error && recordings.length > 0 && (
            <div className="flex flex-col gap-2 mb-8">
              {recordings.map((rec) => (
                <button
                  key={rec.id}
                  onClick={() => { vibrate(8); onOpenRecording(rec.id); }}
                  className="premium-card p-4 flex items-center gap-3 text-left no-tap-highlight hover:border-gold-500/30 transition-all"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-ivory-100 text-sm font-medium truncate">{rec.title || t('Untitled Sermon')}</p>
                    <p className="text-ivory-600 text-xs mt-1 truncate">
                      {formatDate(rec.startedAt)} · {formatDuration(rec.durationMs)}
                      {rec.preacher ? ` · ${rec.preacher}` : ''}
                    </p>
                  </div>
                  <ChevronRight size={14} className="text-ivory-600 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
