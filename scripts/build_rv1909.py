#!/usr/bin/env python3
"""
SOLAPATH RV1909 (Reina-Valera 1909) Conversion Script

Converts eBible.org RV1909 mobile HTML files into per-book JSON chunks
matching SOLAPATH's WEB Bible format.

Input:  Directory of HTM files (spaRV1909_html.zip extracted)
Output: src/data/bible/rv1909/<book>.json files

Source: https://ebible.org/find/details.php?id=spaRV1909
License: Public Domain
"""

import json
import os
import re
import sys
import glob
from html.parser import HTMLParser

# eBible.org book abbreviation -> SOLAPATH canonical book ID
BOOK_MAP = {
    'GEN': 'GEN', 'EXO': 'EXO', 'LEV': 'LEV', 'NUM': 'NUM', 'DEU': 'DEU',
    'JOS': 'JOS', 'JDG': 'JDG', 'RUT': 'RUT', '1SA': '1SA', '2SA': '2SA',
    '1KI': '1KI', '2KI': '2KI', '1CH': '1CH', '2CH': '2CH', 'EZR': 'EZR',
    'NEH': 'NEH', 'EST': 'EST', 'JOB': 'JOB', 'PSA': 'PSA', 'PRO': 'PRO',
    'ECC': 'ECC', 'SNG': 'SNG', 'ISA': 'ISA', 'JER': 'JER', 'LAM': 'LAM',
    'EZK': 'EZK', 'DAN': 'DAN', 'HOS': 'HOS', 'JOL': 'JOL', 'AMO': 'AMO',
    'OBA': 'OBA', 'JON': 'JON', 'MIC': 'MIC', 'NAM': 'NAM', 'HAB': 'HAB',
    'ZEP': 'ZEP', 'HAG': 'HAG', 'ZEC': 'ZEC', 'MAL': 'MAL',
    'MAT': 'MAT', 'MRK': 'MRK', 'LUK': 'LUK', 'JHN': 'JHN', 'ACT': 'ACT',
    'ROM': 'ROM', '1CO': '1CO', '2CO': '2CO', 'GAL': 'GAL', 'EPH': 'EPH',
    'PHP': 'PHP', 'COL': 'COL', '1TH': '1TH', '2TH': '2TH',
    '1TI': '1TI', '2TI': '2TI', 'TIT': 'TIT', 'PHM': 'PHM',
    'HEB': 'HEB', 'JAS': 'JAS', '1PE': '1PE', '2PE': '2PE',
    '1JN': '1JN', '2JN': '2JN', '3JN': '3JN', 'JUD': 'JUD', 'REV': 'REV',
}

# Canonical ID -> Spanish display name
ID_TO_SPANISH = {
    'GEN': 'Génesis', 'EXO': 'Éxodo', 'LEV': 'Levítico', 'NUM': 'Números',
    'DEU': 'Deuteronomio', 'JOS': 'Josué', 'JDG': 'Jueces', 'RUT': 'Rut',
    '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Reyes', '2KI': '2 Reyes',
    '1CH': '1 Crónicas', '2CH': '2 Crónicas', 'EZR': 'Esdras', 'NEH': 'Nehemías',
    'EST': 'Ester', 'JOB': 'Job', 'PSA': 'Salmos', 'PRO': 'Proverbios',
    'ECC': 'Eclesiastés', 'SNG': 'Cantares', 'ISA': 'Isaías', 'JER': 'Jeremías',
    'LAM': 'Lamentaciones', 'EZK': 'Ezequiel', 'DAN': 'Daniel', 'HOS': 'Oseas',
    'JOL': 'Joel', 'AMO': 'Amós', 'OBA': 'Abdías', 'JON': 'Jonás', 'MIC': 'Miqueas',
    'NAM': 'Nahúm', 'HAB': 'Habacuc', 'ZEP': 'Sofonías', 'HAG': 'Hageo',
    'ZEC': 'Zacarías', 'MAL': 'Malaquías', 'MAT': 'Mateo', 'MRK': 'Marcos',
    'LUK': 'Lucas', 'JHN': 'Juan', 'ACT': 'Hechos', 'ROM': 'Romanos',
    '1CO': '1 Corintios', '2CO': '2 Corintios', 'GAL': 'Gálatas', 'EPH': 'Efesios',
    'PHP': 'Filipenses', 'COL': 'Colosenses', '1TH': '1 Tesalonicenses',
    '2TH': '2 Tesalonicenses', '1TI': '1 Timoteo', '2TI': '2 Timoteo',
    'TIT': 'Tito', 'PHM': 'Filemón', 'HEB': 'Hebreos', 'JAS': 'Santiago',
    '1PE': '1 Pedro', '2PE': '2 Pedro', '1JN': '1 Juan', '2JN': '2 Juan',
    '3JN': '3 Juan', 'JUD': 'Judas', 'REV': 'Apocalipsis',
}


class ChapterParser(HTMLParser):
    """Read verse text inside eBible's main element, ending before its footer.

    Verse-number spans are labels, not Scripture. Inline formatting is removed
    without changing its text; paragraph/poetry boundaries become whitespace.
    Empty source markers remain absent from the output, without renumbering any
    verse. In this edition those markers contain no text to import.
    """

    VOID_TAGS = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
                 'link', 'meta', 'param', 'source', 'track', 'wbr'}
    BLOCK_TAGS = {'div', 'p', 'br'}
    FOOTER_CLASSES = {'tnav', 'footnote', 'copyright'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.verses = []
        self.empty_markers = []
        self.markers = []
        self.stack = []
        self.main_depth = None
        self.label_depth = None
        self.ignored_depth = None
        self.number = None
        self.parts = []
        self.done = False

    def finish_verse(self):
        if self.number is not None:
            text = re.sub(r'\s+', ' ', ''.join(self.parts)).strip()
            if text:
                self.verses.append({'verse': self.number, 'text': text})
            else:
                self.empty_markers.append(self.number)
        self.number = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if self.done:
            return
        attrs = dict(attrs)
        classes = set((attrs.get('class') or '').split())
        if self.markers and classes & self.FOOTER_CLASSES:
            self.finish_verse()
            self.done = True
            return
        if tag not in self.VOID_TAGS:
            self.stack.append(tag)
        if tag == 'div' and 'main' in classes and self.main_depth is None:
            self.main_depth = len(self.stack)
        if tag in {'script', 'style'} and self.ignored_depth is None:
            self.ignored_depth = len(self.stack)
        if self.main_depth is None or self.ignored_depth is not None:
            return
        if tag == 'span' and 'verse' in classes:
            marker = re.fullmatch(r'V([1-9]\d*)', attrs.get('id') or '')
            if marker is None:
                raise ValueError('Invalid verse marker')
            number = int(marker.group(1))
            if self.markers and number <= self.markers[-1]:
                raise ValueError('Duplicate or out-of-order verse marker')
            self.finish_verse()
            self.number = number
            self.markers.append(number)
            self.label_depth = len(self.stack)
        elif tag in self.BLOCK_TAGS and self.number is not None:
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if self.done or tag in self.VOID_TAGS:
            return
        if tag not in self.stack:
            return
        index = len(self.stack) - 1 - self.stack[::-1].index(tag)
        if self.label_depth is not None and self.label_depth >= index + 1:
            self.label_depth = None
        if self.ignored_depth is not None and self.ignored_depth >= index + 1:
            self.ignored_depth = None
        if self.main_depth is not None and self.main_depth >= index + 1:
            self.finish_verse()
            self.main_depth = None
            self.done = True
        elif tag in self.BLOCK_TAGS and self.number is not None:
            self.parts.append(' ')
        del self.stack[index:]

    def handle_data(self, data):
        if (not self.done and self.main_depth is not None
                and self.number is not None and self.label_depth is None
                and self.ignored_depth is None):
            self.parts.append(data)

    def close(self):
        super().close()
        if self.label_depth is not None:
            raise ValueError('Unclosed verse-number label')
        self.finish_verse()
        if not self.markers:
            raise ValueError('No verse markers found inside the main element')


def parse_htm_file(filepath):
    """Extract Scripture; never treat navigation or copyright as verse text."""
    with open(filepath, 'r', encoding='utf-8-sig') as f:
        parser = ChapterParser()
        parser.feed(f.read())
        parser.close()
    return parser.verses


def main():
    input_dir = sys.argv[1] if len(sys.argv) > 1 else '/tmp/rv1909_raw'
    output_dir = sys.argv[2] if len(sys.argv) > 2 else 'src/data/bible/rv1909'

    if not os.path.exists(input_dir):
        print(f"Error: Input directory {input_dir} not found", file=sys.stderr)
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)

    htm_files = sorted(glob.glob(os.path.join(input_dir, '*.htm')))
    book_chapters = {}

    for filepath in htm_files:
        filename = os.path.basename(filepath)
        # Only match chapter files like JHN01.htm, 1CH03.htm, etc.
        if not re.match(r'^[A-Z0-9]+\d+\.htm$', filename):
            continue

        # Split into book prefix and chapter number
        # Books starting with digits: 1CH01 -> book=1CH, ch=01
        # Books starting with letters: JHN03 -> book=JHN, ch=03
        match = re.match(r'^([A-Z0-9]+?)(\d+)\.htm$', filename)
        if not match:
            continue
        book_abbr = match.group(1)
        chapter_num = int(match.group(2))

        book_id = BOOK_MAP.get(book_abbr)
        if not book_id:
            print(f"WARNING: Unknown book abbreviation: {book_abbr} ({filename})", file=sys.stderr)
            continue

        if book_id not in book_chapters:
            book_chapters[book_id] = {}

        verses = parse_htm_file(filepath)
        if chapter_num in book_chapters[book_id]:
            raise ValueError(f'Duplicate chapter: {book_id} {chapter_num}')
        book_chapters[book_id][chapter_num] = verses

    missing = set(BOOK_MAP.values()) - set(book_chapters)
    if missing:
        raise ValueError(f'Missing source books: {sorted(missing)}')

    # Write output files
    file_count = 0
    total_verses = 0

    for book_id, chapters in book_chapters.items():
        sorted_chapters = []
        for ch_num in sorted(chapters.keys()):
            sorted_chapters.append({
                'chapter': ch_num,
                'verses': chapters[ch_num],
            })
            total_verses += len(chapters[ch_num])

        output_path = os.path.join(output_dir, f"{book_id.lower()}.json")
        with open(output_path, 'w', encoding='utf-8') as f:
            json.dump({
                'book': ID_TO_SPANISH.get(book_id, book_id),
                'book_id': book_id,
                'translation': 'RV1909',
                'chapters': sorted_chapters,
            }, f, ensure_ascii=False, separators=(',', ':'))
        file_count += 1

    # Write index file
    index_data = {
        'translation': 'RV1909',
        'language': 'es',
        'books': {bid: ID_TO_SPANISH.get(bid, bid) for bid in sorted(book_chapters.keys())},
    }
    index_path = os.path.join(output_dir, 'index.json')
    with open(index_path, 'w', encoding='utf-8') as f:
        json.dump(index_data, f, ensure_ascii=False, indent=2)

    print(f"BOOK COUNT: {file_count}")
    print(f"TOTAL VERSES: {total_verses}")
    print(f"OUTPUT DIR: {output_dir}")

    expected = set(BOOK_MAP.values())
    found = set(book_chapters.keys())
    missing = expected - found
    extra = found - expected
    if missing:
        print(f"MISSING BOOKS: {sorted(missing)}")
    if extra:
        print(f"EXTRA BOOKS: {sorted(extra)}")
    if not missing and not extra:
        print("ALL 66 BOOKS PRESENT")


if __name__ == '__main__':
    main()
