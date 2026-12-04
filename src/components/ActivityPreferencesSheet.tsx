import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ShieldCheck, X } from 'lucide-react';
import { LoadingState } from '@/components/States';
import { vibrate } from '@/lib/utils';
import { type ActivityPreferences } from '@/lib/activityTypes';
import { loadActivityPreferences, saveActivityPreferences } from '@/lib/activityEngine';
import PushNotificationsSection from '@/components/PushNotificationsSection';
import AnnouncementPreferences from '@/components/AnnouncementPreferences';
import { isPushSupported } from '@/lib/pushNotifications';
import { useLanguage } from '@/lib/i18n';

interface Props {
  userId: string;
  onClose: () => void;
  presentation?: 'sheet' | 'screen';
}

const OPTIONS: { key: keyof ActivityPreferences; label: string; hint: string }[] = [
  { key: 'family_activity', label: 'Family updates', hint: 'Activity from your Family' },
  { key: 'circle_activity', label: 'Circle updates', hint: 'Activity and check-ins from your Circles' },
  { key: 'prayer_activity', label: 'Prayer requests', hint: 'New and updated prayer requests' },
  { key: 'encouragement_activity', label: 'Encouragement', hint: 'Encouragement sent to you' },
  { key: 'sermon_activity', label: 'Sermon discussions', hint: 'New sermon discussions' },
];

export default function ActivityPreferencesSheet({ userId, onClose, presentation = 'sheet' }: Props) {
  const { t } = useLanguage();
  const [prefs, setPrefs] = useState<ActivityPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savingKey, setSavingKey] = useState<keyof ActivityPreferences | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [reload, setReload] = useState(0);
  const saving = useRef(false);
  const fullScreen = presentation === 'screen';
  const supported = isPushSupported();

  useEffect(() => {
    let cancelled = false;
    loadActivityPreferences(userId)
      .then(p => {
        if (cancelled) return;
        setPrefs(p);
        setLoadError(false);
      })
      .catch(() => { if (!cancelled) setLoadError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, reload]);

  const retry = useCallback(() => {
    if (saving.current) return;
    setLoading(true);
    setLoadError(false);
    setReload(n => n + 1);
  }, []);

  async function toggle(key: keyof ActivityPreferences) {
    if (!prefs || saving.current || loading || loadError) return;
    saving.current = true;
    setSavingKey(key);
    setSaveError(false);
    vibrate(8);
    const next = !prefs[key];
    try {
      await saveActivityPreferences(userId, { [key]: next });
      setPrefs(previous => previous ? { ...previous, [key]: next } : previous);
    } catch {
      // The server remains the source of truth. Do not display a failed
      // write as successful; reload because the outcome may be uncertain.
      setSaveError(true);
      try {
        const current = await loadActivityPreferences(userId);
        setPrefs(current);
      } catch {
        setLoadError(true);
      }
    } finally {
      saving.current = false;
      setSavingKey(null);
    }
  }

  const inner = (
    <>
      <div className="flex items-center justify-between gap-3 mb-3 shrink-0">
        <div className="flex items-center gap-3">
          {fullScreen && <Bell size={22} className="text-gold-400" />}
          <h1 className="font-serif text-xl text-ivory-50">{t(fullScreen ? 'Notifications' : 'Activity settings')}</h1>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost" aria-label={t('Close settings')}><X size={20} /></button>
      </div>
      <p className="text-ivory-500 text-sm mb-5 leading-relaxed">
        {t('Choose what appears in your Activity feed.')}
        {' '}{t('Changes apply to new activity across your account. Existing items may remain visible.')}
      </p>

      <section aria-label={t('Activity settings')} className={fullScreen ? 'premium-card p-5' : ''}>
        {fullScreen && <p className="ui-label mb-2">{t('Activity settings')}</p>}
        {loading && <LoadingState message={t('Loading settings...')} />}
        {!loading && loadError && (
          <div role="alert" className="space-y-3">
            <p className="text-error text-sm">{t('Could not load your settings.')}</p>
            <button type="button" className="btn-secondary w-full" onClick={retry}>{t('Try again')}</button>
          </div>
        )}
        {!loading && !loadError && prefs && (
          <ul className="flex flex-col divide-y divide-ink-700">
            {OPTIONS.map(opt => (
              <li key={opt.key} className="flex items-center justify-between py-4 gap-4">
                <div>
                  <p className="text-ivory-100 text-sm font-medium">{t(opt.label)}</p>
                  <p className="text-ivory-500 text-xs mt-0.5">{t(opt.hint)}</p>
                </div>
                <button type="button" role="switch" aria-checked={prefs[opt.key]} aria-label={t(opt.label)}
                  disabled={savingKey !== null} aria-busy={savingKey === opt.key}
                  onClick={() => void toggle(opt.key)}
                  className={`relative w-12 h-7 rounded-full shrink-0 transition-colors duration-300 disabled:opacity-50 ${prefs[opt.key] ? 'bg-gold-500' : 'bg-ink-700'}`}>
                  <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300 ${prefs[opt.key] ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {saveError && <p role="alert" className="text-red-400 text-xs mt-4">{t('That change did not save. Please try again.')}</p>}
      </section>

      <section className={fullScreen ? 'premium-card p-5 mt-4' : ''} aria-label={t('Phone alerts')}>
        {supported ? <PushNotificationsSection userId={userId} /> : (
          <div className={fullScreen ? '' : 'mt-5 pt-5 border-t border-ink-700'}>
            <p className="text-ivory-100 text-sm font-medium">{t('Phone alerts')}</p>
            <p className="text-ivory-500 text-xs mt-2 leading-relaxed">{t('Phone alerts are currently available on iPhone. Your in-app Activity settings still work here.')}</p>
          </div>
        )}
      </section>

      {fullScreen && <AnnouncementPreferences key={userId} />}

      <section className={fullScreen ? 'premium-card p-5 mt-4' : 'mt-6 pt-4 border-t border-ink-700'}>
        <div className="flex items-center gap-2 mb-2">
          <ShieldCheck size={17} className="text-gold-400 shrink-0" />
          <p className="text-ivory-100 text-sm font-medium">{t('Notification privacy')}</p>
        </div>
        <p className="text-ivory-500 text-xs leading-relaxed">{t('Notifications never include prayer text, Check-In details, sermon content, private notes, or child information.')}</p>
        <p className="text-ivory-500 text-xs leading-relaxed mt-2">{t('Member names and group labels may appear in alerts. Manage lock-screen previews in your device settings.')}</p>
      </section>
      {fullScreen && (
        <p className="text-ivory-500 text-xs leading-relaxed mt-5 mb-3">{t('Personal daily reminders and church-wide announcements are not available yet. Onboarding reminders are managed separately during onboarding.')}</p>
      )}
    </>
  );

  if (fullScreen) {
    return <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col overflow-hidden">
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 pt-14 safe-top nav-safe-padding pb-8">{inner}</main>
    </div>;
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain bg-ink-900 border border-ink-700 rounded-t-3xl sm:rounded-3xl p-6 pb-10 animate-fade-in-up" role="dialog" aria-modal="true" aria-label={t('Activity settings')}>{inner}</div>
    </div>
  );
}
