#!/usr/bin/env python3
"""Offline verification of bundled Scripture against pinned publisher editions.

This intentionally does not import either conversion script. WEB is read with
an exclusion-based main-body lexer, including every non-editorial text class.
RV1909 is read from USFX and cross-checked with the publisher's independent HTML
serialization. Plain text normalization removes markup and collapses whitespace;
it does not change words, accents, case, punctuation, or verse numbers.
"""

import argparse
from collections import Counter
from hashlib import sha256
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
BOOK_CODES = (
    'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST '
    'JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB '
    'ZEP HAG ZEC MAL '
    'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT '
    'PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'
).split()
EXPECTED_ARCHIVES = {'web-html', 'rv-html', 'rv-usfx'}


class VerificationError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def normalized(text):
    return re.sub(r'\s+', ' ', text).strip()


def reference(key):
    return f'{key[0]} {key[1]}:{key[2]}'


def corpus_digest(rows):
    content = ''.join(f'{b}\t{c}\t{v}\t{text}\n'
                      for (b, c, v), text in sorted(rows.items()))
    return sha256(content.encode('utf-8')).hexdigest()


def compare_rows(expected, actual, label):
    missing = sorted(expected.keys() - actual.keys())
    extra = sorted(actual.keys() - expected.keys())
    changed = sorted(key for key in expected.keys() & actual.keys()
                     if expected[key] != actual[key])
    require(not (missing or extra or changed),
            f'{label}: {len(missing)} missing, {len(extra)} extra, '
            f'{len(changed)} text differences; first references: '
            + ', '.join(reference(key) for key in (missing + extra + changed)[:5]))


class PublisherHTML(HTMLParser):
    """Read all main-body text except explicit editorial/navigation classes."""

    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
            'meta', 'param', 'source', 'track', 'wbr'}
    NOTES = {'notemark', 'popup', 'footnote', 'copyright', 'tnav'}
    EDITORIAL = {'mt', 'mt1', 'mt2', 'mt3', 'ms1', 'ms2', 'sp', 'qa', 's',
                 's1', 's2', 'r', 'chapterlabel', 'toc', 'toc1', 'toc2'}
    POSITIONED_HEADINGS = {'d', 'ms'}

    def __init__(self, label):
        super().__init__(convert_charrefs=True)
        self.label = label
        self.stack = []
        self.done = False
        self.current = None
        self.parts = []
        self.verses = {}
        self.headings = []
        self.pending_headings = []
        self.heading_parts = None
        self.classes = Counter()

    def finish_verse(self):
        if self.current is not None:
            require(self.current not in self.verses,
                    f'{self.label}: duplicate source verse {self.current}')
            self.verses[self.current] = normalized(''.join(self.parts))
        self.current = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if self.done:
            return
        attrs = dict(attrs)
        classes = set((attrs.get('class') or '').split())
        parent = self.stack[-1] if self.stack else {}
        main_root = tag == 'div' and 'main' in classes
        in_main = main_root or parent.get('in_main', False)
        if in_main and classes & {'tnav', 'footnote', 'copyright'}:
            self.finish_verse()
            self.done = True
            return
        blocked = parent.get('blocked', False) or bool(classes & self.NOTES)
        blocked = blocked or tag in {'script', 'style'}
        heading_root = (in_main and tag == 'div' and not blocked
                        and bool(classes & self.POSITIONED_HEADINGS))
        if heading_root:
            require(self.heading_parts is None, f'{self.label}: nested heading')
            self.heading_parts = []
        blocked = blocked or bool(classes & self.EDITORIAL)
        marker = in_main and tag == 'span' and 'verse' in classes and not blocked
        if marker:
            match = re.fullmatch(r'V([1-9]\d*)', attrs.get('id') or '')
            require(match is not None, f'{self.label}: invalid verse marker')
            number = int(match.group(1))
            require(self.current is None or number > self.current,
                    f'{self.label}: source verse order')
            self.finish_verse()
            self.current = number
            for text in self.pending_headings:
                self.headings.append({'beforeVerse': number, 'text': text})
            self.pending_headings.clear()
        if in_main and not parent.get('blocked', False):
            self.classes.update(classes)
        label = marker or parent.get('label', False)
        frame = {'tag': tag, 'in_main': in_main, 'main_root': main_root,
                 'blocked': blocked, 'label': label, 'heading_root': heading_root}
        if (in_main and not blocked and not label and self.current is not None
                and self.heading_parts is None and tag in {'div', 'p', 'br'}):
            self.parts.append(' ')
        if tag not in self.VOID:
            self.stack.append(frame)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.done or tag in self.VOID:
            return
        require(bool(self.stack) and self.stack[-1]['tag'] == tag,
                f'{self.label}: unbalanced HTML at </{tag}>')
        frame = self.stack.pop()
        if frame['heading_root']:
            text = normalized(''.join(self.heading_parts))
            require(bool(text), f'{self.label}: empty heading')
            self.pending_headings.append(text)
            self.heading_parts = None
        elif (frame['in_main'] and not frame['blocked'] and not frame['label']
              and self.current is not None and self.heading_parts is None
              and tag in {'div', 'p'}):
            self.parts.append(' ')
        if frame['main_root']:
            self.finish_verse()
            self.done = True

    def handle_data(self, data):
        if self.done or not self.stack:
            return
        frame = self.stack[-1]
        if not frame['in_main'] or frame['blocked'] or frame['label']:
            return
        if self.heading_parts is not None:
            self.heading_parts.append(data)
        elif self.current is not None:
            self.parts.append(data)

    def finish(self):
        self.close()
        self.finish_verse()
        require(self.done and self.heading_parts is None and not self.pending_headings,
                f'{self.label}: incomplete main content or unpositioned heading')
        require(bool(self.verses), f'{self.label}: no source verses')
        return self.verses, self.headings, self.classes


def read_html_corpus(archive, codes, label):
    rows, headings, counts = {}, {}, Counter()
    chapters = set()
    for name in sorted(archive.namelist()):
        match = re.fullmatch(r'([A-Z0-9]{3})(\d+)\.htm', name)
        if not match or match.group(1) not in codes or int(match.group(2)) == 0:
            continue
        book, chapter = match.group(1), int(match.group(2))
        require((book, chapter) not in chapters, f'{label}: duplicate chapter')
        chapters.add((book, chapter))
        parser = PublisherHTML(f'{label}/{name}')
        parser.feed(archive.read(name).decode('utf-8-sig'))
        verses, chapter_headings, classes = parser.finish()
        counts.update(classes)
        for number, text in verses.items():
            rows[book, chapter, number] = text
        if chapter_headings:
            headings[book, chapter] = chapter_headings
    require(len(chapters) == 1189, f'{label}: expected 1189 chapter files')
    require({book for book, _ in chapters} == set(codes), f'{label}: source books')
    return rows, headings, counts


def read_usfx(archive):
    document = ET.fromstring(archive.read('spaRV1909_usfx.xml'))
    rows = {}
    for book in document.findall('book'):
        code = book.get('id')
        require(code in BOOK_CODES, f'USFX: unexpected book {code}')
        state = {'chapter': None, 'verse': None, 'parts': []}

        def finish():
            if state['verse'] is not None:
                key = (code, state['chapter'], state['verse'])
                require(key not in rows, f'USFX: duplicate {reference(key)}')
                rows[key] = normalized(''.join(state['parts']))
            state['verse'] = None
            state['parts'] = []

        def append(text):
            if state['verse'] is not None and text:
                state['parts'].append(text)

        def walk(element):
            if element.tag == 'c':
                finish()
                state['chapter'] = int(element.get('id'))
                return
            if element.tag == 'v':
                finish()
                state['verse'] = int(element.get('id'))
                return
            if element.tag == 've':
                finish()
                return
            if element.tag in {'f', 'fe', 'x', 'fig'}:
                return
            append(element.text)
            for child in element:
                walk(child)
                append(child.tail)

        walk(book)
        finish()
    require({key[0] for key in rows} == set(BOOK_CODES), 'USFX: expected 66 books')
    return rows


def verify_signed_file_hashes(archive):
    signed = archive.read('signature.txt.asc').decode('utf-8-sig')
    require(signed.startswith('-----BEGIN PGP SIGNED MESSAGE-----'),
            'WEB: missing clear-signed checksum manifest')
    checksums = re.findall(r'^([0-9a-f]{64})  (.+)\r?$', signed, re.MULTILINE)
    require(len(checksums) == 1505, 'WEB: expected 1505 signed file checksums')
    checked = set()
    for expected, name in checksums:
        name = name.rstrip('\r')
        require(name not in checked, f'WEB: duplicate checksum entry {name}')
        checked.add(name)
        require(sha256(archive.read(name)).hexdigest() == expected,
                f'WEB: publisher file checksum mismatch for {name}')
    require(set(archive.namelist()) == checked | {'keys.asc', 'signature.txt.asc'},
            'WEB: archive file set differs from signed checksum manifest')
    # Cryptographic signer identity was checked separately and is recorded in
    # source-lock.json. Every run verifies the pinned archive and all file hashes.
    return len(checked)


def load_archives(lock):
    require(lock.get('version') == 1, 'Unsupported Scripture source-lock version')
    archives = {}
    evidence = []
    for row in lock['archives']:
        identity = row['id']
        require(identity in EXPECTED_ARCHIVES and identity not in archives,
                'Unexpected or duplicate source archive id')
        relative = Path(row['path'])
        require(not relative.is_absolute() and '..' not in relative.parts,
                f'{identity}: source archive path must stay in repository')
        content = (ROOT / relative).read_bytes()
        digest = sha256(content).hexdigest()
        require(len(content) == row['bytes'], f'{identity}: source archive byte count')
        require(digest == row['sha256'], f'{identity}: source archive SHA-256 mismatch')
        archive = ZipFile(io.BytesIO(content))
        require(len(set(archive.namelist())) == len(archive.namelist()),
                f'{identity}: duplicate archive members')
        archives[identity] = archive
        evidence.append({'id': identity, 'bytes': len(content), 'sha256': digest})
    require(set(archives) == EXPECTED_ARCHIVES, 'Missing source archive')
    return archives, evidence


def read_bundle(directory, translation, mapping):
    require({p.name for p in directory.iterdir()} ==
            {name + '.json' for name in mapping.values()} | {'index.json'},
            f'{translation}: expected 66 book JSON files and one index')
    rows, headings, books = {}, {}, {}
    for code, filename in mapping.items():
        data = json.loads((directory / f'{filename}.json').read_text(encoding='utf-8'))
        require(data['translation'] == translation, f'{translation}/{filename}: identity')
        require(isinstance(data['book'], str) and bool(data['book'].strip()),
                f'{translation}/{filename}: book title')
        if translation == 'RV1909':
            require(data['book_id'] == code, f'RV1909/{filename}: book id')
        chapters = data['chapters']
        chapter_numbers = [chapter['chapter'] for chapter in chapters]
        require(chapter_numbers == list(range(1, len(chapters) + 1)),
                f'{translation}/{filename}: chapter ordering or missing chapter')
        books[code] = data
        for chapter in chapters:
            number = chapter['chapter']
            verses = chapter['verses']
            numbers = [verse['verse'] for verse in verses]
            require(numbers == sorted(set(numbers)) and all(type(v) is int and v > 0
                    for v in numbers), f'{translation}/{filename}/{number}: verse order')
            for verse in verses:
                text = verse['text']
                require(isinstance(text, str) and bool(text) and normalized(text) == text,
                        f'{translation}/{filename}/{number}: noncanonical or empty text')
                rows[code, number, verse['verse']] = text
            chapter_headings = chapter.get('headings', [])
            if chapter_headings:
                targets = [heading['beforeVerse'] for heading in chapter_headings]
                require(targets == sorted(targets) and all(target in numbers
                        for target in targets), f'{translation}: heading position')
                require(all(set(heading) == {'beforeVerse', 'text'}
                        and isinstance(heading['text'], str) and bool(heading['text'])
                        and normalized(heading['text']) == heading['text']
                        for heading in chapter_headings), f'{translation}: heading schema')
                headings[code, number] = chapter_headings
    index = json.loads((directory / 'index.json').read_text(encoding='utf-8'))
    require(index['translation'] == translation, f'{translation}: index identity')
    if translation == 'WEB':
        indexed = {row['file']: row for row in index['books']}
        require(len(index['books']) == 66 and len(indexed) == 66,
                'WEB: duplicate or missing index books')
        expected = {filename: {'file': filename, 'book': books[code]['book'],
                    'chapters': len(books[code]['chapters']),
                    'verses': sum(len(chapter['verses']) for chapter in books[code]['chapters'])}
                    for code, filename in mapping.items()}
        require(indexed == expected, 'WEB: index differs from bundled books')
    else:
        require(index['language'] == 'es' and index['books'] ==
                {code: books[code]['book'] for code in mapping}, 'RV1909: index mismatch')
    return rows, headings


def verify(bundle, lock_path):
    lock = json.loads(lock_path.read_text(encoding='utf-8'))
    mapping = lock['webBookCodes']
    require(set(mapping) == set(BOOK_CODES) and len(set(mapping.values())) == 66,
            'Source lock: WEB book-code mapping must contain the canonical 66 books')
    require(all(re.fullmatch(r'[a-z0-9]+', name) for name in mapping.values()),
            'Source lock: invalid WEB filename')
    archives, evidence = load_archives(lock)
    checksums = verify_signed_file_hashes(archives['web-html'])
    web, web_headings, web_classes = read_html_corpus(archives['web-html'], mapping, 'WEB')
    require(len(web) == 31103 and sum(bool(text) for text in web.values()) == 31098,
            'WEB: publisher marker/verse count')
    require(web_classes['qs'] == 74 and web_classes['d'] == 138
            and web_classes['ms'] == 5 and web_classes['sp'] == 33,
            'WEB: poetry, positioned heading or speaker label count')
    web_actual, web_actual_headings = read_bundle(bundle / 'web', 'WEB', mapping)
    compare_rows({k: v for k, v in web.items() if v}, web_actual, 'WEB bundle/source')
    require(web_headings == web_actual_headings, 'WEB: positioned source headings differ')
    rv = read_usfx(archives['rv-usfx'])
    rv_html, rv_headings, _ = read_html_corpus(archives['rv-html'], mapping, 'RV1909')
    compare_rows(rv, rv_html, 'RV1909 publisher USFX/HTML')
    require(not rv_headings, 'RV1909: unexpected source headings')
    require(len(rv) == 31102 and sum(bool(text) for text in rv.values()) == 31084,
            'RV1909: publisher marker/verse count')
    rv_actual, rv_actual_headings = read_bundle(bundle / 'rv1909', 'RV1909',
                                              {code: code.lower() for code in mapping})
    compare_rows({k: v for k, v in rv.items() if v}, rv_actual, 'RV1909 bundle/source')
    require(not rv_actual_headings, 'RV1909: unexpected bundled headings')
    headings_json = json.dumps([
        {'book': book, 'chapter': chapter, 'headings': headings}
        for (book, chapter), headings in sorted(web_headings.items())
    ], ensure_ascii=False, separators=(',', ':')).encode('utf-8')

    def summary(source, actual):
        return {'books': len({key[0] for key in actual}),
                'chapters': len({key[:2] for key in actual}), 'verses': len(actual),
                'emptySourceMarkers': [reference(key) for key, text in sorted(source.items())
                                       if not text],
                'canonicalSha256': corpus_digest(actual), 'textDifferences': 0}

    return {'ok': True, 'archives': evidence, 'webPublisherFileHashesVerified': checksums,
            'WEB': {**summary(web, web_actual), 'selahTextBlocks': web_classes['qs'],
                    'positionedHeadings': sum(map(len, web_headings.values())),
                    'headingsSha256': sha256(headings_json).hexdigest(),
                    'omittedEditorialSpeakerLabels': web_classes['sp']},
            'RV1909': {**summary(rv, rv_actual), 'publisherHtmlUsfxTextDifferences': 0}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', type=Path, default=ROOT / 'src/data/bible')
    parser.add_argument('--lock', type=Path, default=ROOT / 'tests/scripture/source-lock.json')
    args = parser.parse_args()
    try:
        result = verify(args.bundle, args.lock)
    except (VerificationError, KeyError, ValueError, OSError) as error:
        print(json.dumps({'ok': False, 'error': str(error)}), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
