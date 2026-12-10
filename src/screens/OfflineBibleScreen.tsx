import { Fragment, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCw } from 'lucide-react';
import { BIBLE_BOOKS, getBook, getBookDisplayName, type BibleChapter, type BibleTranslation } from '@/lib/bibleTypes';
import { fetchOfflineChapter, getOfflineAdjacentChapter, readOfflineBiblePreferences,
  writeOfflineBiblePreferences, type OfflineBiblePreferences, type OfflineBibleTextScale } from '@/lib/offlineBible';
import ScriptureHeadings from '@/components/ScriptureHeadings';
import { useLanguage } from '@/lib/i18n';

const TEXT_SIZES: Record<OfflineBibleTextScale, string> = {
  small: 'text-[16px] leading-[1.65]',
  default: 'text-[18px] leading-[1.7]',
  large: 'text-[20px] leading-[1.75]',
  extra_large: 'text-[22px] leading-[1.8]',
};

// This screen reads bundled public Scripture and device-only preferences. It
// neither loads an account nor grants access to any authenticated feature.
export default function OfflineBibleScreen({ onReturnToApp }: { onReturnToApp: () => void }) {
  const { language, t } = useLanguage();
  const copy = language === 'es' ? {
    title: 'Biblia sin conexión', return: 'Volver a SOLAPATH', book: 'Libro', chapter: 'Capítulo',
    translation: 'Traducción', size: 'Tamaño del texto', previous: 'Capítulo anterior', next: 'Capítulo siguiente',
    reading: 'Lectura bíblica', notice: 'Conéctate para usar notas, marcas y otras funciones de tu cuenta.',
    loading: 'Cargando capítulo…', error: 'No se pudo cargar este capítulo desde tu dispositivo.',
    retry: 'Intentar de nuevo', sizes: ['Pequeño', 'Predeterminado', 'Grande', 'Muy grande'],
  } : {
    title: 'Offline Bible', return: 'Return to SOLAPATH', book: 'Book', chapter: 'Chapter',
    translation: 'Translation', size: 'Text size', previous: 'Previous chapter', next: 'Next chapter',
    reading: 'Bible reading', notice: 'Connect to use notes, markings, and other account features.',
    loading: 'Loading chapter…', error: 'Could not load this chapter from your device.',
    retry: 'Try Again', sizes: ['Small', 'Default', 'Large', 'Extra large'],
  };
  const [preferences, setPreferences] = useState(() => readOfflineBiblePreferences(language === 'es' ? 'RV1909' : 'WEB'));
  const [load, setLoad] = useState<{ key: string; data: BibleChapter | null; failed: boolean }>({ key: '', data: null, failed: false });
  const [retry, setRetry] = useState(0);
  const scrollRef = useRef<HTMLElement>(null);
  const scrollPosition = useRef(preferences.scrollTop);
  const { book, chapter, translation, textScale } = preferences;
  const chapterKey = `${translation}:${book}:${chapter}`;
  const visible = load.key === chapterKey ? load.data : null;
  const failed = load.key === chapterKey && load.failed;

  useEffect(() => {
    writeOfflineBiblePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    let active = true;
    setLoad({ key: chapterKey, data: null, failed: false });
    void fetchOfflineChapter(book, chapter, translation).then((data) => {
      if (active) setLoad({ key: chapterKey, data, failed: false });
    }).catch(() => {
      if (active) setLoad({ key: chapterKey, data: null, failed: true });
    });
    return () => { active = false; };
  }, [book, chapter, translation, chapterKey, retry]);

  useEffect(() => {
    if (!visible || !scrollRef.current) return;
    scrollRef.current.scrollTop = preferences.scrollTop;
    scrollPosition.current = preferences.scrollTop;
  }, [visible, textScale, preferences.scrollTop]);

  function changePreferences(patch: Partial<OfflineBiblePreferences>, resetPosition = false) {
    if (resetPosition) scrollPosition.current = 0;
    setPreferences((current) => ({ ...current, ...patch, scrollTop: scrollPosition.current }));
  }

  function returnToApp() {
    writeOfflineBiblePreferences({ ...preferences, scrollTop: scrollPosition.current });
    onReturnToApp();
  }

  const previous = getOfflineAdjacentChapter(book, chapter, -1);
  const next = getOfflineAdjacentChapter(book, chapter, 1);
  const chapterCount = getBook(book)?.chapters ?? 1;
  const fieldClass = 'w-full rounded-lg border border-ink-600/40 bg-ink-900 px-3 py-2 text-base text-ivory-100';

  return <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col overflow-hidden safe-top safe-bottom">
    <header className="shrink-0 px-5 pt-4 pb-3 border-b border-ink-700/30">
      <button type="button" onClick={returnToApp} className="flex items-center gap-2 text-sm text-gold-300 py-2 no-tap-highlight">
        <ArrowLeft size={16} aria-hidden="true" />{copy.return}
      </button>
      <h1 className="font-serif text-2xl text-ivory-50 mt-1">{copy.title}</h1>
      <p className="text-xs text-ivory-400 mt-2">{copy.notice}</p>
      <div className="grid grid-cols-2 gap-3 mt-4">
        <label className="text-xs text-ivory-400 space-y-1">{copy.book}
          <select aria-label={copy.book} value={book} className={fieldClass} onChange={(event) => changePreferences({ book: event.target.value, chapter: 1 }, true)}>
            {BIBLE_BOOKS.map((item) => <option key={item.name} value={item.name} translate="no">{getBookDisplayName(item.name, translation)}</option>)}
          </select>
        </label>
        <label className="text-xs text-ivory-400 space-y-1">{copy.chapter}
          <select aria-label={copy.chapter} value={chapter} className={fieldClass} onChange={(event) => changePreferences({ chapter: Number(event.target.value) }, true)}>
            {Array.from({ length: chapterCount }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
          </select>
        </label>
        <label className="text-xs text-ivory-400 space-y-1">{copy.translation}
          <select aria-label={copy.translation} value={translation} className={fieldClass} onChange={(event) => changePreferences({ translation: event.target.value as BibleTranslation }, true)}>
            <option value="WEB">{language === 'es' ? 'WEB · Inglés' : 'WEB · English'}</option><option value="RV1909">RV1909 · Español</option>
          </select>
        </label>
        <label className="text-xs text-ivory-400 space-y-1">{copy.size}
          <select aria-label={copy.size} value={textScale} className={fieldClass} onChange={(event) => changePreferences({ textScale: event.target.value as OfflineBibleTextScale })}>
            {(Object.keys(TEXT_SIZES) as OfflineBibleTextScale[]).map((size, index) => <option key={size} value={size}>{copy.sizes[index]}</option>)}
          </select>
        </label>
      </div>
      <div className="flex items-center justify-between gap-3 mt-3">
        <button type="button" aria-label={copy.previous} disabled={!previous} onClick={() => { if (previous) changePreferences(previous, true); }} className="p-2 rounded-lg text-gold-300 disabled:opacity-30 no-tap-highlight">
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <p className="font-serif text-ivory-100 text-center" translate="no">{getBookDisplayName(book, translation)} {chapter} · {translation}</p>
        <button type="button" aria-label={copy.next} disabled={!next} onClick={() => { if (next) changePreferences(next, true); }} className="p-2 rounded-lg text-gold-300 disabled:opacity-30 no-tap-highlight">
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>
    </header>
    <main ref={scrollRef} aria-label={copy.reading} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5" onScroll={(event) => {
      if (!visible) return;
      scrollPosition.current = Math.max(0, Math.round(event.currentTarget.scrollTop));
      writeOfflineBiblePreferences({ ...preferences, scrollTop: scrollPosition.current });
    }}>
      {!visible && !failed && <p role="status" className="text-ivory-400 text-sm py-6 text-center">{copy.loading}</p>}
      {failed && <div role="alert" className="rounded-xl border border-error/30 bg-error/10 px-4 py-5 text-center">
        <p className="text-ivory-200 text-sm mb-4">{copy.error}</p>
        <button type="button" className="btn-primary" onClick={() => setRetry((value) => value + 1)}><RotateCw size={15} aria-hidden="true" />{copy.retry}</button>
      </div>}
      {visible && <article translate="no" lang={translation === 'RV1909' ? 'es' : 'en'} className="space-y-2">
        {visible.verses.map((verse) => <Fragment key={verse.verse}>
          <ScriptureHeadings headings={visible.headings ?? []} beforeVerse={verse.verse} textSizeClass={TEXT_SIZES[textScale]} />
          <p className={`font-serif text-ivory-100 ${TEXT_SIZES[textScale]}`}>
            <sup className="text-ivory-500 text-xs mr-2">{verse.verse}</sup>{verse.text}
          </p>
        </Fragment>)}
      </article>}
      <p className="text-xs text-ivory-500 leading-relaxed mt-8 pb-4">{t('Offline texts: World English Bible (June 14, 2017 edition) and Reina-Valera 1909, supplied by eBible.org as public-domain texts.')}</p>
    </main>
  </div>;
}
