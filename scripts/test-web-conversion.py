#!/usr/bin/env python3
"""Exercise WEB extraction boundaries without network access or external tools."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT_DIR = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('convert_web', SCRIPT_DIR / 'convert_web.py')
web = importlib.util.module_from_spec(spec)
spec.loader.exec_module(web)


def source_html(body):
    return '<!DOCTYPE html><html><body><div class="main">' + body + '</div></body></html>'


def parse(body):
    parser = web.SourceChapter()
    parser.feed(source_html(body))
    return parser.finish()


class WebConversionTests(unittest.TestCase):
    def test_headings_keep_section_positions_and_decode_entities_without_notes(self):
        result = parse(
            '<div class="d">A &amp; B. <a class="notemark">*'
            '<span class="popup">Not Scripture</span></a></div>'
            '<div class="q"><span class="verse" id="V1">1&#160;</span>First. '
            + ''.join(f'<span class="verse" id="V{n}">{n}</span>Text. ' for n in range(2, 9))
            + '</div><div class="d">BET</div>'
            '<div class="q"><span class="verse" id="V9">9&#160;</span>Ninth.</div>'
            '<div class="footnote"><div class="d">Excluded footer</div></div>')
        self.assertEqual(result['headings'], [
            {'beforeVerse': 1, 'text': 'A & B.'},
            {'beforeVerse': 9, 'text': 'BET'},
        ])
        self.assertEqual(result['verses'][0], {'verse': 1, 'text': 'First.'})

    def test_distinct_book_and_psalm_headings_are_not_merged(self):
        result = parse(
            '<div class="ms">BOOK 1</div><div class="d">A Psalm.</div>'
            '<div class="p"><span class="verse" id="V1">1</span>Text.</div>')
        self.assertEqual(result['headings'], [
            {'beforeVerse': 1, 'text': 'BOOK 1'},
            {'beforeVerse': 1, 'text': 'A Psalm.'},
        ])

    def test_selah_stays_with_original_verse_and_speaker_label_is_not_verse_text(self):
        result = parse(
            '<div class="q"><span class="verse" id="V1">1</span>First.</div>'
            '<div class="qs">Selah.</div><div class="sp">Beloved</div>'
            '<div class="q">Continuation. <span class="verse" id="V2">2</span>Second.</div>')
        self.assertEqual(result, {'verses': [
            {'verse': 1, 'text': 'First. Selah. Continuation.'},
            {'verse': 2, 'text': 'Second.'},
        ]})

    def test_unknown_body_blocks_and_unplaced_headings_fail(self):
        for body in ['<div class="new-poetry">Lost words</div>',
                     '<div class="d">No next verse</div>',
                     '<div class="p">Unnumbered text</div>',
                     '<div class="d">Unclosed heading']:
            with self.subTest(body=body), self.assertRaises(ValueError):
                parse(body)

    def make_fixture(self, root):
        html = root / 'html'
        html.mkdir()
        (html / 'OBA01.htm').write_text(source_html(
            '<div class="mt">The Book of Obadiah</div>'
            '<div class="d">Preserved heading.</div><div class="p">'
            '<span class="verse" id="V1">1&#160;</span> In <em>the</em>\n beginning. '
            '<span class="verse" id="V2">2&#160;</span>The earth &amp; sky. '
            '<span class="verse" id="V3">3&#160;</span>'
            '<a class="notemark">*<span class="popup">Variant in footnote.</span></a>'
            '</div>'), encoding='utf-8')
        return html

    def test_conversion_preserves_fragments_without_fake_heading_or_empty_verses(self):
        with tempfile.TemporaryDirectory() as temporary:
            html = self.make_fixture(Path(temporary))
            result = web.convert_book('obadiah', html)
        self.assertEqual(result, {
            'translation': 'WEB', 'book': 'Obadiah', 'chapters': [{
                'chapter': 1,
                'verses': [{'verse': 1, 'text': 'In the beginning.'},
                           {'verse': 2, 'text': 'The earth & sky.'}],
                'headings': [{'beforeVerse': 1, 'text': 'Preserved heading.'}],
            }],
        })

    def test_heading_targeting_empty_verse_and_duplicate_markers_fail(self):
        for body in [
            '<div class="d">Empty verse</div><div class="p">'
            '<span class="verse" id="V1">1</span>'
            '<span class="verse" id="V2">2</span>Actual text.</div>',
            '<div class="p"><span class="verse" id="V1">1</span>First.'
            '<span class="verse" id="V1">1</span>Duplicate.</div>',
        ]:
            with self.subTest(body=body), self.assertRaises(ValueError):
                parse(body)

    def test_missing_source_fails_before_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            html = self.make_fixture(root)
            (html / 'OBA01.htm').unlink()
            with self.assertRaises(FileNotFoundError), contextlib.redirect_stdout(io.StringIO()):
                web.main([str(html), str(root / 'output'), '--book', 'obadiah'])
            self.assertFalse((root / 'output').exists())

    def test_explicit_local_paths_produce_identical_bytes_on_repeat(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            html = self.make_fixture(root)
            for name in ('output1', 'output2'):
                with contextlib.redirect_stdout(io.StringIO()):
                    web.main([str(html), str(root / name), '--book', 'obadiah'])
            for filename in ('obadiah.json', 'index.json'):
                self.assertEqual((root / 'output1' / filename).read_bytes(),
                                 (root / 'output2' / filename).read_bytes())

    def test_bundled_superscriptions_book_divisions_acrostics_and_selah(self):
        data = json.loads((SCRIPT_DIR.parent / 'src/data/bible/web/psalms.json').read_text())
        chapters = {chapter['chapter']: chapter for chapter in data['chapters']}
        self.assertEqual(sum(len(chapter.get('headings', [])) for chapter in chapters.values()), 143)
        self.assertEqual(chapters[1]['headings'], [{'beforeVerse': 1, 'text': 'BOOK 1'}])
        self.assertEqual(chapters[23]['headings'], [{'beforeVerse': 1, 'text': 'A Psalm by David.'}])
        self.assertEqual(chapters[119]['headings'][0], {'beforeVerse': 1, 'text': 'ALEPH'})
        self.assertEqual(chapters[119]['headings'][-1], {'beforeVerse': 169, 'text': 'TAV'})
        self.assertEqual([heading['beforeVerse'] for heading in chapters[119]['headings']],
                         list(range(1, 177, 8)))
        self.assertEqual(chapters[145]['headings'],
                         [{'beforeVerse': 1, 'text': 'A praise psalm by David.'}])
        for verse in (2, 4, 8):
            self.assertTrue(chapters[3]['verses'][verse - 1]['text'].endswith('Selah.'))
        self.assertTrue(chapters[9]['verses'][15]['text'].endswith('Meditation. Selah.'))
        self.assertIn('answer them. Selah. They never change',
                      chapters[55]['verses'][18]['text'])
        for chapter in chapters.values():
            numbers = {verse['verse'] for verse in chapter['verses']}
            for heading in chapter.get('headings', []):
                self.assertIn(heading['beforeVerse'], numbers)
                self.assertNotIn('This is an acrostic psalm', heading['text'])


if __name__ == '__main__':
    unittest.main()
