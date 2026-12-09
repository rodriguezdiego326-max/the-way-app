#!/usr/bin/env python3
"""Regression tests for the RV1909 chapter-final navigation contamination."""

import json
from pathlib import Path
import unittest

from build_rv1909 import ChapterParser


def parse(body, footer="<ul class='tnav'><li>Juan &lt; 1 &gt;</li></ul>"
          "<div class='copyright'>Public Domain</div>"):
    parser = ChapterParser()
    parser.feed("<html><body><ul class='tnav'><li>Top navigation</li></ul>"
                "<div class='main'><div class='chapterlabel'>1</div>"
                + body + footer + "</div></body></html>")
    parser.close()
    return parser


def marker(number):
    return f'<span class="verse" id="V{number}">{number}&#160;</span>'


class RV1909ConversionTests(unittest.TestCase):
    def test_footer_is_excluded_for_numbered_and_multiword_books(self):
        for name in ('1 Crónicas', '2 Corintios', 'San Mateo',
                     'Cantar de los Cantares'):
            with self.subTest(book=name):
                result = parse('<div class="p">' + marker(54)
                               + 'Estos fueron los duques de Edom.</div>',
                               f'<ul class="tnav"><li>{name}</li>'
                               '<li>&lt;</li><li>1</li><li>&gt;</li></ul>'
                               '<div class="copyright">Public Domain</div>')
                self.assertEqual(result.verses, [
                    {'verse': 54, 'text': 'Estos fueron los duques de Edom.'}])

    def test_empty_source_markers_create_no_footer_verses_or_renumbering(self):
        result = parse('<div class="p">' + marker(38) + 'Texto anterior.'
                       + marker(39) + ' ' + marker(40) + '\n'
                       + marker(41) + '</div>')
        self.assertEqual(result.verses, [{'verse': 38, 'text': 'Texto anterior.'}])
        self.assertEqual(result.empty_markers, [39, 40, 41])
        result = parse('<div class="p">' + marker(1) + marker(2)
                       + 'Texto con su número original.</div>')
        self.assertEqual(result.verses[0]['verse'], 2)

    def test_entities_are_decoded_without_changing_punctuation(self):
        result = parse('<div class="p">' + marker(1)
                       + '&ldquo;Jehov&#225;&rdquo; &amp; &#xE9;l: '
                       '&lt;señal&gt;&nbsp;&mdash;&nbsp;&apos;fin&apos;.</div>')
        self.assertEqual(result.verses[0]['text'],
                         '“Jehová” & él: <señal> — \'fin\'.')

    def test_inline_formatting_does_not_add_or_remove_words(self):
        result = parse('<div class="p">' + marker(1)
                       + '<span class="add">Aquél</span> era la luz; '
                       'co<em>sas</em> mayores.</div>')
        self.assertEqual(result.verses[0]['text'],
                         'Aquél era la luz; cosas mayores.')

    def test_paragraph_and_poetry_continuations_preserve_word_boundaries(self):
        result = parse('<div class="p">' + marker(1) + 'Primera línea.</div>'
                       '<div class="q1">Segunda línea;<br>tercera línea.</div>'
                       '<p>' + marker(2) + 'Otro versículo.</p>')
        self.assertEqual(result.verses, [
            {'verse': 1, 'text': 'Primera línea. Segunda línea; tercera línea.'},
            {'verse': 2, 'text': 'Otro versículo.'}])

    def test_footnote_or_copyright_boundaries_end_scripture(self):
        for footer in ('<div class="footnote">Editorial note.</div>',
                       '<div class="copyright">Public Domain</div>'):
            with self.subTest(footer=footer):
                result = parse('<p>' + marker(1) + 'Texto.</p>', footer)
                self.assertEqual(result.verses, [{'verse': 1, 'text': 'Texto.'}])

    def test_content_outside_main_and_script_elements_are_excluded(self):
        parser = ChapterParser()
        parser.feed('<div class="main"><p>' + marker(1)
                    + 'Texto<script>not Scripture</script>.</p></div>'
                    + marker(2) + 'Outside main')
        parser.close()
        self.assertEqual(parser.verses, [{'verse': 1, 'text': 'Texto.'}])

    def test_duplicate_or_out_of_order_markers_fail(self):
        for numbers in ((1, 1), (2, 1)):
            with self.subTest(numbers=numbers):
                with self.assertRaisesRegex(ValueError, 'verse marker'):
                    parse('<p>' + marker(numbers[0]) + 'Texto.'
                          + marker(numbers[1]) + 'Texto.</p>')

    def test_missing_or_invalid_markers_fail(self):
        with self.assertRaisesRegex(ValueError, 'No verse markers'):
            parse('<p>A page without Scripture markers.</p>')
        with self.assertRaisesRegex(ValueError, 'Invalid verse marker'):
            parse('<p><span class="verse" id="bad">1</span>Texto.</p>')

    def test_complete_bundled_corpus_has_no_footer_or_empty_pseudoverses(self):
        root = Path(__file__).resolve().parents[1] / 'src/data/bible/rv1909'
        files = sorted(p for p in root.glob('*.json') if p.stem != 'index')
        self.assertEqual(len(files), 66)
        chapter_count = 0
        verse_count = 0
        for path in files:
            book = json.loads(path.read_text(encoding='utf-8'))
            self.assertEqual(book['translation'], 'RV1909')
            chapter_count += len(book['chapters'])
            for chapter in book['chapters']:
                numbers = [v['verse'] for v in chapter['verses']]
                self.assertEqual(numbers, sorted(set(numbers)))
                for verse in chapter['verses']:
                    verse_count += 1
                    self.assertTrue(verse['text'].strip(),
                                    (book['book_id'], chapter['chapter'], verse))
                    self.assertNotIn('Public Domain', verse['text'])
        self.assertEqual(chapter_count, 1189)
        self.assertEqual(verse_count, 31084)


if __name__ == '__main__':
    unittest.main()
