import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

const source = readFileSync('src/components/ScriptureHeadings.tsx', 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const context = vm.createContext({ exports: {}, require: (name) => {
  assert.equal(name, 'react/jsx-runtime');
  return jsxRuntime;
} });
vm.runInContext(code, context);
const render = (headings, beforeVerse) => renderToStaticMarkup(
  context.exports.default({ headings, beforeVerse, textSizeClass: 'text-lg' }),
);

test('source headings appear only at their original verse boundary', () => {
  const headings = [
    { beforeVerse: 1, text: 'BOOK 5' },
    { beforeVerse: 1, text: 'A Psalm by David.' },
    { beforeVerse: 9, text: 'BET' },
  ];
  const first = render(headings, 1);
  assert.ok(first.indexOf('BOOK 5') < first.indexOf('A Psalm by David.'));
  assert.doesNotMatch(first, /BET/);
  assert.match(render(headings, 9), /BET/);
  assert.equal(render(headings, 8), '');
  assert.doesNotMatch(first, /button|data-verse|data-token-index/);
  assert.match(first, /translate="no"/);
});

test('headings remain escaped text, with no fabricated verse or interactive markup', () => {
  assert.match(render([{ beforeVerse: 1, text: '<em>Source & heading</em>' }], 1),
    /&lt;em&gt;Source &amp; heading&lt;\/em&gt;/);
  assert.equal(render([], 1), '');
});

test('WEB provider returns headings separately and never inserts them into verse selections', async () => {
  const providerCode = ts.transpileModule(readFileSync('src/lib/localWEBProvider.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const headings = [{ beforeVerse: 1, text: 'Source heading.' }];
  const verses = [{ verse: 1, text: 'First verse.' }, { verse: 2, text: 'Second verse.' }];
  const ctx = vm.createContext({ exports: {}, require: (name) => {
    assert.equal(name, './jsonAsset');
    return { fetchJsonAsset: async () => ({ translation: 'WEB', chapters: [
      { chapter: 1, headings, verses },
      { chapter: 2, verses: [{ verse: 1, text: 'No heading.' }] },
    ] }) };
  } });
  vm.runInContext(providerCode, ctx);
  const provider = ctx.exports.localWEBProvider;
  assert.equal((await provider.getChapter('WEB', 'Psalm', 1)).headings, headings);
  assert.deepEqual(Array.from(await provider.getVerses('WEB', 'Psalm', 1, 1, 2)), verses);
  assert.equal((await provider.getChapter('WEB', 'Psalm', 2)).headings.length, 0);
});
