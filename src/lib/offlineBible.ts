import { BIBLE_BOOKS, getBook, type BibleChapter, type BibleTranslation } from './bibleTypes';
import { localWEBProvider } from './localWEBProvider';
import { localRV1909Provider } from './localRV1909Provider';

export const OFFLINE_BIBLE_STORAGE_KEY = 'solapath_offline_bible_v1';
export type OfflineBibleTextScale = 'small' | 'default' | 'large' | 'extra_large';
export interface OfflineBiblePreferences {
  translation: BibleTranslation;
  book: string;
  chapter: number;
  textScale: OfflineBibleTextScale;
  scrollTop: number;
}
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

function localPreferencesStorage(): PreferenceStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; }
  catch { return null; }
}

function translationValue(value: unknown): BibleTranslation | null {
  return value === 'WEB' || value === 'RV1909' ? value : null;
}

export function readOfflineBiblePreferences(
  fallback: BibleTranslation = 'WEB',
  storage: PreferenceStorage | null = localPreferencesStorage(),
): OfflineBiblePreferences {
  let translation = translationValue(fallback) ?? 'WEB';
  let saved: Record<string, unknown> = {};
  try { translation = translationValue(storage?.getItem('solapath_translation')) ?? translation; }
  catch { /* Preferences must never prevent access to bundled Scripture. */ }
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(OFFLINE_BIBLE_STORAGE_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        && 'version' in parsed && parsed.version === 1) saved = parsed as Record<string, unknown>;
  } catch { /* Ignore unavailable or malformed local preferences. */ }
  const book = typeof saved.book === 'string' ? getBook(saved.book) : undefined;
  const validChapter = typeof saved.chapter === 'number' && Number.isInteger(saved.chapter)
    && saved.chapter >= 1 && saved.chapter <= (book?.chapters ?? 0);
  const chapter = validChapter ? saved.chapter as number : 1;
  const textScale = typeof saved.textScale === 'string'
    && ['small', 'default', 'large', 'extra_large'].includes(saved.textScale)
    ? saved.textScale as OfflineBibleTextScale : 'default';
  const scrollTop = validChapter && typeof saved.scrollTop === 'number' && Number.isFinite(saved.scrollTop)
    && saved.scrollTop >= 0 && saved.scrollTop <= 1_000_000 ? Math.round(saved.scrollTop) : 0;
  return { translation: translationValue(saved.translation) ?? translation,
    book: book?.name ?? 'John', chapter, textScale, scrollTop };
}

export function writeOfflineBiblePreferences(
  preferences: OfflineBiblePreferences,
  storage: PreferenceStorage | null = localPreferencesStorage(),
): void {
  try {
    storage?.setItem(OFFLINE_BIBLE_STORAGE_KEY, JSON.stringify({
      version: 1, translation: preferences.translation, book: preferences.book,
      chapter: preferences.chapter, textScale: preferences.textScale,
      scrollTop: preferences.scrollTop,
    }));
  } catch { /* Reading still works when local storage is unavailable or full. */ }
}

export function getOfflineAdjacentChapter(book: string, chapter: number, step: -1 | 1): {
  book: string; chapter: number;
} | null {
  const index = BIBLE_BOOKS.findIndex((item) => item.name === book);
  const current = BIBLE_BOOKS[index];
  if (!current || !Number.isInteger(chapter) || chapter < 1 || chapter > current.chapters) return null;
  const nextChapter = chapter + step;
  if (nextChapter >= 1 && nextChapter <= current.chapters) return { book, chapter: nextChapter };
  const adjacent = BIBLE_BOOKS[index + step];
  return adjacent ? { book: adjacent.name, chapter: step === 1 ? 1 : adjacent.chapters } : null;
}

export async function fetchOfflineChapter(
  book: string, chapter: number, translation: BibleTranslation,
): Promise<BibleChapter> {
  const info = getBook(book);
  if (!info || !Number.isInteger(chapter) || chapter < 1 || chapter > info.chapters
      || !translationValue(translation)) throw new Error('Invalid offline Scripture reference');
  const provider = translation === 'RV1909' ? localRV1909Provider : localWEBProvider;
  const data = await provider.getChapter(translation, book, chapter);
  if (!Array.isArray(data.verses) || !data.verses.length) throw new Error('Invalid offline Scripture asset');
  let previous = 0;
  for (const verse of data.verses) {
    if (!verse || !Number.isInteger(verse.verse) || verse.verse <= previous
        || typeof verse.text !== 'string' || !verse.text.trim()) throw new Error('Invalid offline Scripture asset');
    previous = verse.verse;
  }
  const headings = data.headings ?? [];
  if (!Array.isArray(headings)) throw new Error('Invalid offline Scripture headings');
  let beforeVerse = 0;
  for (const heading of headings) {
    if (!heading || !Number.isInteger(heading.beforeVerse) || heading.beforeVerse < beforeVerse
        || !data.verses.some((verse) => verse.verse === heading.beforeVerse)
        || typeof heading.text !== 'string' || !heading.text.trim()) throw new Error('Invalid offline Scripture headings');
    beforeVerse = heading.beforeVerse;
  }
  return data;
}
