import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadModule(path, dependencies = {}) {
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = vm.createContext({ exports: {}, require: (name) => {
    assert.ok(Object.hasOwn(dependencies, name), `Unexpected import: ${name}`);
    return dependencies[name];
  } });
  vm.runInContext(code, context);
  return context.exports;
}
const tokenizer = loadModule('src/lib/scriptureTokenizer.ts');
const { alignScriptureMark } = loadModule('src/lib/scriptureMarkAlignment.ts', {
  './scriptureTokenizer': tokenizer,
});

function savedMark(text, selectedText, overrides = {}) {
  const tokens = tokenizer.tokenizeVerse(text);
  const start = text.indexOf(selectedText);
  assert.ok(start >= 0);
  const end = start + selectedText.length;
  const tokenStart = tokens.findIndex((token) => token.startOffset === start);
  const tokenEnd = tokens.findIndex((token) => token.endOffset === end);
  assert.ok(tokenStart >= 0 && tokenEnd >= tokenStart);
  return Object.freeze({ id: 'preserved-record', translation: 'WEB',
    selected_text: selectedText, token_start: tokenStart, token_end: tokenEnd,
    start_offset: start, end_offset: end, ...overrides });
}

const correctedVerses = [
  { file: 'habakkuk', chapter: 3, verse: 3,
    oldText: 'God came from Teman, the Holy One from Mount Paran. His glory covered the heavens, and his praise filled the earth.',
    selectedText: 'His glory covered the heavens,' },
  { file: 'habakkuk', chapter: 3, verse: 9,
    oldText: 'You uncovered your bow. You called for your sworn arrows. You split the earth with rivers.',
    selectedText: 'You split the earth with rivers.' },
  { file: 'psalms', chapter: 55, verse: 19,
    oldText: 'God, who is enthroned forever, will hear and answer them. They never change, who don’t fear God.',
    selectedText: 'They never change, who don’t fear God.' },
  { file: 'psalms', chapter: 57, verse: 3,
    oldText: 'He will send from heaven, and save me, he rebukes the one who is pursuing me. God will send out his loving kindness and his truth.',
    selectedText: 'God will send out his loving kindness and his truth.' },
];

for (const fixture of correctedVerses) {
  test(`saved words remain on the same words after ${fixture.file} ${fixture.chapter}:${fixture.verse} correction`, () => {
    const book = JSON.parse(readFileSync(`src/data/bible/web/${fixture.file}.json`, 'utf8'));
    const text = book.chapters.find((chapter) => chapter.chapter === fixture.chapter)
      .verses.find((verse) => verse.verse === fixture.verse).text;
    const saved = savedMark(fixture.oldText, fixture.selectedText);
    const before = JSON.stringify(saved);
    const result = alignScriptureMark(saved, text, 'WEB');
    assert.equal(result.status, 'realigned');
    assert.equal(result.mark.id, saved.id);
    assert.equal(result.mark.token_start, saved.token_start + 2);
    assert.equal(result.mark.token_end, saved.token_end + 2);
    assert.equal(tokenizer.getSelectedText(tokenizer.tokenizeVerse(text),
      result.mark.token_start, result.mark.token_end), fixture.selectedText);
    assert.equal(text.slice(result.mark.start_offset, result.mark.end_offset), fixture.selectedText);
    assert.equal(JSON.stringify(saved), before, 'Saved database-shaped record must not be changed');
    assert.notEqual(result.mark, saved, 'Alignment produces a display-only copy');
  });
}

test('current ranges and newly created markings keep their exact indices', () => {
  const text = 'He hears. Selah. He answers.';
  const saved = savedMark(text, 'He answers.');
  const result = alignScriptureMark(saved, text, 'WEB');
  assert.equal(result.status, 'exact');
  assert.equal(result.mark.token_start, saved.token_start);
  assert.equal(result.mark.token_end, saved.token_end);
  assert.equal(JSON.stringify(result.mark), JSON.stringify(saved));
});

test('a valid original range wins even when the selected word repeats', () => {
  const saved = savedMark('Grace Grace', 'Grace');
  const result = alignScriptureMark(saved, 'Grace Grace', 'WEB');
  assert.equal(result.status, 'exact');
  assert.equal(result.mark.token_start, 0);
});

test('ambiguous, partial-token and missing text are not painted or guessed', () => {
  for (const [selected, text] of [
    ['Grace', 'Grace Grace'],
    ['art', 'heart artfully'],
    ['missing', 'Present text.'],
    ['Paran. His glory', 'Paran. Selah. His glory'],
  ]) {
    const saved = savedMark(selected, selected, { token_start: 90, token_end: 90 });
    const before = JSON.stringify(saved);
    const result = alignScriptureMark(saved, text, 'WEB');
    assert.equal(result.status, 'unresolved', `${selected} in ${text}`);
    assert.equal(result.mark, null);
    assert.equal(JSON.stringify(saved), before);
  }
});

test('switching to Spanish never paints an English word mark, even on matching text', () => {
  const saved = savedMark('No.', 'No.');
  const switched = alignScriptureMark(saved, 'No.', 'RV1909');
  assert.equal(switched.status, 'other-translation');
  assert.equal(switched.mark, null);
  assert.equal(alignScriptureMark(saved, 'No.', 'WEB').status, 'exact');
  const spanish = savedMark('No.', 'No.', { translation: 'RV1909' });
  assert.equal(alignScriptureMark(spanish, 'No.', 'RV1909').status, 'exact');
});

test('whole-verse annotations retain existing access and missing word metadata is preserved unpainted', () => {
  const whole = Object.freeze({ id: 'whole-verse', translation: 'WEB', selected_text: null,
    token_start: null, token_end: null, start_offset: null, end_offset: null });
  const result = alignScriptureMark(whole, 'Texto en español.', 'RV1909');
  assert.equal(result.status, 'whole-verse');
  assert.equal(result.mark, whole);
  const incomplete = Object.freeze({ ...whole, token_start: 0, token_end: 2 });
  assert.equal(alignScriptureMark(incomplete, 'Current text.', 'WEB').status, 'unresolved');
  assert.equal(alignScriptureMark(incomplete, undefined, 'WEB').mark, null);
});

test('selected text without token metadata is a word mark, never a whole-verse highlight', () => {
  const legacy = Object.freeze({ id: 'legacy-word', translation: 'WEB', selected_text: 'Grace',
    token_start: null, token_end: null, start_offset: null, end_offset: null });
  const aligned = alignScriptureMark(legacy, 'Grace and peace.', 'WEB');
  assert.equal(aligned.status, 'realigned');
  assert.equal(aligned.mark.token_start, 0);
  assert.equal(aligned.mark.token_end, 0);
  assert.equal(alignScriptureMark(legacy, 'Peace.', 'WEB').status, 'unresolved');
  assert.equal(alignScriptureMark(legacy, 'Grace', 'RV1909').status, 'other-translation');
  assert.equal(legacy.token_start, null);
});

test('realigned copies make overlap checks follow current text instead of stale offsets', () => {
  const old = 'Before. After.';
  const current = 'Before. Selah. After.';
  const saved = savedMark(old, 'After.');
  const { mark } = alignScriptureMark(saved, current, 'WEB');
  assert.equal(tokenizer.rangesOverlap(2, 2, mark.token_start, mark.token_end), false,
    'The newly restored Selah token is not part of the old mark');
  assert.equal(tokenizer.rangesOverlap(4, 4, mark.token_start, mark.token_end), true,
    'The original selected word remains occupied');
  assert.equal(saved.token_start, 2, 'Saved original offset remains intact');
});
