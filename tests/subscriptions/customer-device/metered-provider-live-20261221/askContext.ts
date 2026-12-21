// Shared by the app and the Edge handler. An older client may still send
// the entire thread, even after Memory was switched off on another device.
type Turn = { role: 'user' | 'assistant'; body: string };
type PriorReference = {
  canonical_book: string; chapter: number; verse_start: number; verse_end: number;
  role: 'primary' | 'supporting';
};

export const CANONICAL_BOOK_NAMES = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
  "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
  "Nehemiah", "Esther", "Job", "Psalm", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon",
  "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
  "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi",
  "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians",
  "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians",
  "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter",
  "1 John", "2 John", "3 John", "Jude", "Revelation",
];

export function validPriorReference(ref: PriorReference): boolean {
  return !!ref && CANONICAL_BOOK_NAMES.includes(ref.canonical_book)
    && [ref.chapter,ref.verse_start,ref.verse_end].every(n=>Number.isSafeInteger(n) && n>0)
    && ref.verse_end>=ref.verse_start && (ref.role==='primary'||ref.role==='supporting');
}

export function recentTurns(history: Turn[] | undefined, enabled: boolean): Turn[] {
  if (enabled !== true || !Array.isArray(history)) return [];
  // Use a contiguous tail. Omit an oversized turn and anything before it
  // instead of changing the meaning of a question by cutting it in half.
  const turns: Turn[] = [];
  for (const turn of history.slice(-4).reverse()) {
    if (!turn || !['assistant', 'user'].includes(turn.role) || typeof turn.body !== 'string' ||
        !turn.body.trim() || turn.body.length > 2000) break;
    turns.unshift({ role: turn.role, body: turn.body });
  }
  return turns;
}

// “Which verse?” needs only the previous passage coordinates. Never copy
// the answer summary, user notes or extra fields into this pointer.
export function versePointer(context?: { scripture_references: PriorReference[] } | null) {
  const refs = context?.scripture_references;
  if (!Array.isArray(refs) || !refs.length || refs.length > 20 || !refs.every(validPriorReference)) return undefined;
  return {
    topic: '',
    scripture_references: refs.map(({ canonical_book, chapter, verse_start, verse_end, role }) =>
      ({ canonical_book, chapter, verse_start, verse_end, role })),
  };
}
