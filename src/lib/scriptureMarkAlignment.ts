import { getSelectedText, tokenizeVerse } from './scriptureTokenizer';

interface SavedWordMark {
  translation: string;
  selected_text: string | null;
  token_start: number | null;
  token_end: number | null;
  start_offset: number | null;
  end_offset: number | null;
}

export type ScriptureMarkAlignmentStatus =
  | 'whole-verse'
  | 'exact'
  | 'realigned'
  | 'unresolved'
  | 'other-translation';

/**
 * Produce a display-only range for the current text without changing the saved
 * record. Verse-level annotations retain their existing cross-translation
 * behavior. Word ranges require their own translation and exact source text.
 */
export function alignScriptureMark<T extends SavedWordMark>(
  saved: T,
  verseText: string | undefined,
  translation: string,
): { status: ScriptureMarkAlignmentStatus; mark: T | null } {
  if (saved.token_start === null && saved.token_end === null && saved.selected_text === null) {
    return { status: 'whole-verse', mark: saved };
  }
  if (saved.translation !== translation) {
    return { status: 'other-translation', mark: null };
  }
  const selected = saved.selected_text;
  if (typeof verseText !== 'string' || typeof selected !== 'string' || !selected.trim()) {
    return { status: 'unresolved', mark: null };
  }
  const tokens = tokenizeVerse(verseText);
  const oldStart = saved.token_start;
  const oldEnd = saved.token_end;
  if (typeof oldStart === 'number' && typeof oldEnd === 'number'
      && Number.isInteger(oldStart) && Number.isInteger(oldEnd)
      && Math.min(oldStart, oldEnd) >= 0 && Math.max(oldStart, oldEnd) < tokens.length
      && tokens[oldStart].text.trim() && tokens[oldEnd].text.trim()
      && getSelectedText(tokens, oldStart, oldEnd) === selected) {
    return { status: 'exact', mark: {
      ...saved,
      start_offset: tokens[Math.min(oldStart, oldEnd)].startOffset,
      end_offset: tokens[Math.max(oldStart, oldEnd)].endOffset,
    } };
  }

  // Search exact strings only at complete token boundaries. A repeated phrase
  // with no still-valid original range is ambiguous and must not be guessed.
  const starts = new Map(tokens.filter((token) => token.text.trim())
    .map((token) => [token.startOffset, token.index]));
  const ends = new Map(tokens.filter((token) => token.text.trim())
    .map((token) => [token.endOffset, token.index]));
  let match: { tokenStart: number; tokenEnd: number; start: number; end: number } | null = null;
  for (let offset = verseText.indexOf(selected); offset !== -1;
    offset = verseText.indexOf(selected, offset + 1)) {
    const end = offset + selected.length;
    const tokenStart = starts.get(offset);
    const tokenEnd = ends.get(end);
    if (tokenStart === undefined || tokenEnd === undefined) continue;
    if (match) return { status: 'unresolved', mark: null };
    match = { tokenStart, tokenEnd, start: offset, end };
  }
  if (!match) return { status: 'unresolved', mark: null };
  return { status: 'realigned', mark: {
    ...saved,
    token_start: match.tokenStart,
    token_end: match.tokenEnd,
    start_offset: match.start,
    end_offset: match.end,
  } };
}
