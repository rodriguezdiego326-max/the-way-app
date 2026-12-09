#!/usr/bin/env python3
"""Build offline WEB chapters from the pinned, signed 2017 publisher HTML.

The intermediate TehShrike JSON loses Selah blocks and positional headings.
Read the publisher HTML directly. Only layout whitespace is normalized;
notes, navigation, book display titles and editorial speaker labels stay out
of numbered verses. Source hashes/signatures are checked by the audit runner.
"""
import argparse
import json
import re
from html.parser import HTMLParser
from pathlib import Path

FILENAME_TO_BOOK = {
    "genesis": "Genesis", "exodus": "Exodus", "leviticus": "Leviticus",
    "numbers": "Numbers", "deuteronomy": "Deuteronomy", "joshua": "Joshua",
    "judges": "Judges", "ruth": "Ruth", "1samuel": "1 Samuel",
    "2samuel": "2 Samuel", "1kings": "1 Kings", "2kings": "2 Kings",
    "1chronicles": "1 Chronicles", "2chronicles": "2 Chronicles",
    "ezra": "Ezra", "nehemiah": "Nehemiah", "esther": "Esther",
    "job": "Job", "psalms": "Psalm", "proverbs": "Proverbs",
    "ecclesiastes": "Ecclesiastes", "songofsolomon": "Song of Solomon",
    "isaiah": "Isaiah", "jeremiah": "Jeremiah", "lamentations": "Lamentations",
    "ezekiel": "Ezekiel", "daniel": "Daniel", "hosea": "Hosea",
    "joel": "Joel", "amos": "Amos", "obadiah": "Obadiah", "jonah": "Jonah",
    "micah": "Micah", "nahum": "Nahum", "habakkuk": "Habakkuk",
    "zephaniah": "Zephaniah", "haggai": "Haggai", "zechariah": "Zechariah",
    "malachi": "Malachi", "matthew": "Matthew", "mark": "Mark",
    "luke": "Luke", "john": "John", "acts": "Acts", "romans": "Romans",
    "1corinthians": "1 Corinthians", "2corinthians": "2 Corinthians",
    "galatians": "Galatians", "ephesians": "Ephesians",
    "philippians": "Philippians", "colossians": "Colossians",
    "1thessalonians": "1 Thessalonians", "2thessalonians": "2 Thessalonians",
    "1timothy": "1 Timothy", "2timothy": "2 Timothy", "titus": "Titus",
    "philemon": "Philemon", "hebrews": "Hebrews", "james": "James",
    "1peter": "1 Peter", "2peter": "2 Peter", "1john": "1 John",
    "2john": "2 John", "3john": "3 John", "jude": "Jude",
    "revelation": "Revelation",
}

BOOK_CODES = dict(zip(FILENAME_TO_BOOK, (
    'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST '
    'JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB '
    'ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH '
    '2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'
).split(), strict=True))
BOOK_CHAPTERS = dict(zip(FILENAME_TO_BOOK, (
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10,
    42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3,
    3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5,
    3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
), strict=True))


def normalize(text):
    return re.sub(r'\s+', ' ', text).strip()


class SourceChapter(HTMLParser):
    """Extract every audited narrative block and positioned heading.

    Fail on an unknown direct body block so a future source-format change
    cannot silently discard Scripture. `qs` is verse text (Selah), not a title.
    """

    VOID_TAGS = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                 'link', 'meta', 'param', 'source', 'track', 'wbr'}
    TEXT_CLASSES = {'p', 'q', 'q2', 'm', 'mi', 'pi', 'nb', 'li', 'qs'}
    HEADING_CLASSES = {'d', 'ms'}
    OMITTED_CLASSES = {'chapterlabel', 'mt', 'mt2', 'mt3', 'sp',
                       'tnav', 'footnote', 'copyright'}
    NOTE_CLASSES = {'notemark', 'popup'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.capture = None
        self.pending = []
        self.headings = []
        self.verses = {}
        self.current_verse = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set(attrs.get('class', '').split())
        parent = self.stack[-1] if self.stack else None
        kind = parent['kind'] if parent else 'outside'
        is_body_block = bool(parent and parent['tag'] == 'div'
                             and 'main' in parent['classes'])
        if tag == 'div' and 'main' in classes:
            kind = 'container'
        elif is_body_block:
            if tag == 'div' and classes & self.TEXT_CLASSES:
                kind = 'text'
            elif tag == 'div' and classes & self.HEADING_CLASSES:
                kind = 'heading'
            elif classes & self.OMITTED_CLASSES:
                kind = 'omit'
            elif tag == 'div' and classes == {'b'}:
                kind = 'blank'
            else:
                raise ValueError(f'Unknown source body block: {tag} {sorted(classes)}')
        if classes & self.NOTE_CLASSES or tag in {'script', 'style'}:
            kind = 'omit'
        if is_body_block and kind == 'heading':
            if self.capture is not None:
                raise ValueError('Nested source heading')
            self.capture = []
        if tag == 'span' and 'verse' in classes:
            if kind != 'text':
                raise ValueError('Verse marker outside narrative text')
            match = re.fullmatch(r'V([1-9]\d*)', attrs.get('id', ''))
            if not match:
                raise ValueError('Invalid source verse marker')
            number = int(match[1])
            if number != (self.current_verse or 0) + 1:
                raise ValueError('Nonconsecutive source verse marker')
            self.current_verse = number
            self.verses[number] = []
            for text in self.pending:
                self.headings.append({'beforeVerse': number, 'text': text})
            self.pending.clear()
            kind = 'marker'
        if tag not in self.VOID_TAGS:
            self.stack.append({'tag': tag, 'classes': classes, 'kind': kind,
                               'body_block': is_body_block})
        elif tag == 'br':
            self.handle_data(' ')

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in self.VOID_TAGS:
            return
        if not self.stack or self.stack[-1]['tag'] != tag:
            raise ValueError(f'Unbalanced source HTML at </{tag}>')
        frame = self.stack.pop()
        if frame['body_block'] and frame['kind'] == 'heading':
            text = normalize(''.join(self.capture))
            if not text:
                raise ValueError('Empty source heading')
            self.pending.append(text)
            self.capture = None
        elif frame['body_block'] and frame['kind'] == 'text' and self.current_verse:
            self.verses[self.current_verse].append(' ')

    def handle_data(self, data):
        if not self.stack:
            return
        kind = self.stack[-1]['kind']
        if kind == 'heading':
            self.capture.append(data)
        elif kind == 'text':
            if self.current_verse is None:
                if data.strip():
                    raise ValueError('Narrative text before the first verse')
            else:
                self.verses[self.current_verse].append(data)
        elif kind in {'container', 'blank'} and data.strip():
            raise ValueError('Unclassified source body text')

    def finish(self):
        self.close()
        if self.stack or self.capture is not None or self.pending:
            raise ValueError('Unclosed source HTML or heading without a following verse')
        verses = [{'verse': number, 'text': normalize(''.join(parts))}
                  for number, parts in self.verses.items()]
        # The source has five empty markers with notes; never invent verse text.
        verses = [verse for verse in verses if verse['text']]
        if not verses:
            raise ValueError('Source chapter has no numbered text')
        verse_numbers = {verse['verse'] for verse in verses}
        if any(heading['beforeVerse'] not in verse_numbers for heading in self.headings):
            raise ValueError('Heading targets an absent verse')
        result = {'verses': verses}
        if self.headings:
            result['headings'] = self.headings
        return result


def convert_chapter(source_path, chapter_number):
    parser = SourceChapter()
    parser.feed(Path(source_path).read_text(encoding='utf-8-sig'))
    return {'chapter': chapter_number, **parser.finish()}


def convert_book(key, html_dir):
    if key not in FILENAME_TO_BOOK:
        raise ValueError(f'Unknown source book: {key}')
    code = BOOK_CODES[key]
    chapters = []
    for number in range(1, BOOK_CHAPTERS[key] + 1):
        suffix = f'{number:03d}' if code == 'PSA' else f'{number:02d}'
        chapters.append(convert_chapter(Path(html_dir) / f'{code}{suffix}.htm', number))
    return {'translation': 'WEB', 'book': FILENAME_TO_BOOK[key], 'chapters': chapters}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input_dir', type=Path, help='Pinned publisher HTML directory')
    parser.add_argument('output_dir', type=Path, help='Destination for offline book JSON')
    parser.add_argument('--book', choices=list(FILENAME_TO_BOOK), action='append',
                        help='Convert only this book (repeatable; default: all 66 books)')
    args = parser.parse_args(argv)
    keys = sorted(set(args.book or FILENAME_TO_BOOK))
    # Validate all requested source chapters before writing any output.
    books = [(key, convert_book(key, args.input_dir)) for key in keys]
    args.output_dir.mkdir(parents=True, exist_ok=True)
    index = []
    for key, book in books:
        (args.output_dir / f'{key}.json').write_text(
            json.dumps(book, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        chapter_count = len(book['chapters'])
        verse_count = sum(len(chapter['verses']) for chapter in book['chapters'])
        index.append({'file': key, 'book': book['book'], 'chapters': chapter_count,
                      'verses': verse_count})
    (args.output_dir / 'index.json').write_text(
        json.dumps({'translation': 'WEB', 'books': index}, ensure_ascii=False,
                   separators=(',', ':')), encoding='utf-8')
    print(f"Converted {len(index)} books, {sum(row['chapters'] for row in index)} chapters, "
          f"{sum(row['verses'] for row in index)} numbered verses, "
          f"{sum(len(ch.get('headings', [])) for _, book in books for ch in book['chapters'])} headings")


if __name__ == '__main__':
    main()
