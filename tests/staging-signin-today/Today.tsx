import { useEffect, useState } from 'react';
import type { Profile } from '@/lib/types';
import { useLanguage } from '@/lib/i18n';
import { getTodayCopy } from '@/lib/todayCopy';
import { getBookDisplayName } from '@/lib/bibleTypes';
import { localWEBProvider } from '@/lib/localWEBProvider';
import { localRV1909Provider } from '@/lib/localRV1909Provider';

interface Props {
  profile: Profile | null;
  onOpenProfile: () => void;
}

export default function StagingToday({ profile, onOpenProfile }: Props) {
  const { language } = useLanguage();
  const copy = getTodayCopy(language);
  const spanish = language === 'es';
  const translation = spanish ? 'RV1909' : 'WEB';
  const [reading, setReading] = useState<{ translation: string; text: string | null }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setReading(undefined);
    const provider = translation === 'RV1909' ? localRV1909Provider : localWEBProvider;
    provider.getVerses(translation, 'John', 1, 5, 5).then(verses => {
      if (active) setReading({ translation, text: verses[0]?.text?.trim() || null });
    }).catch(() => {
      if (active) setReading({ translation, text: null });
    });
    return () => { active = false; };
  }, [attempt, translation]);

  const current = reading?.translation === translation ? reading : undefined;
  const displayName = profile?.display_name;
  const readingLabel = spanish ? 'Lectura bíblica sin conexión' : 'Offline Scripture reading';
  const accountLabel = spanish ? 'Abrir perfil' : 'Open profile';

  return (
    <main className="app-container bg-parchment min-h-[100dvh] nav-safe-padding px-5 pt-10">
      <header className="flex items-start justify-between gap-4 pb-7">
        <div>
          <p className="font-serif text-lg italic text-ivory-300">
            {copy.greeting(new Date().getHours())}{displayName ? `, ${displayName}` : ''}
          </p>
          <h1 className="font-serif text-4xl text-ivory-50 mt-2">{copy.titleLines.join(' ')}</h1>
        </div>
        <button type="button" onClick={onOpenProfile} aria-label={accountLabel}
          className="btn-secondary shrink-0 h-11 w-11 rounded-full p-0">
          {(displayName || 'S').charAt(0).toUpperCase()}
        </button>
      </header>

      <section aria-label={readingLabel} className="premium-card p-5">
        <h2 className="ui-label">{readingLabel}</h2>
        <p className="font-serif text-2xl text-ivory-50 mt-3">
          {getBookDisplayName('John', translation)} 1:5
        </p>
        {!current ? (
          <p role="status" className="mt-3 text-ivory-400">{copy.loadingScripture}</p>
        ) : current.text ? (
          <>
            <blockquote className="font-serif text-lg leading-relaxed mt-3">{current.text}</blockquote>
            <p className="ui-label mt-4">{translation}</p>
          </>
        ) : (
          <>
            <p role="alert" className="mt-3 text-ivory-400">
              {spanish ? 'No se pudo cargar la lectura local.' : 'The offline reading could not load.'}
            </p>
            <button type="button" className="btn-secondary mt-3" onClick={() => setAttempt(value => value + 1)}>
              {copy.tryAgain}
            </button>
          </>
        )}
      </section>
      <p className="text-sm text-ivory-400 mt-5">
        {spanish ? 'La lectura diaria personalizada está desactivada en esta prueba de inicio de sesión.'
          : 'The personalized daily walk is unavailable in this sign-in test.'}
      </p>
    </main>
  );
}
