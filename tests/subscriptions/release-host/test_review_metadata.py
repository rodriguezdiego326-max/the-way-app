"""Local review checks on synthetic images. No captures or uploads."""
import io
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from PIL import Image
from review_screens import catalog, inspect_capture, inspect_folder


def chunk(kind, data):
    return (struct.pack('>I', len(data)) + kind + data +
            struct.pack('>I', zlib.crc32(kind + data)))


class CaptureMetadata(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.path = self.folder / 'synthetic.png'
        with Image.new('RGB', (1080, 2340), 'navy') as im:
            im.paste('gold', (0, 0, 200, 800))
            buf = io.BytesIO()
            im.save(buf, format='PNG')
            self.source = buf.getvalue()

    def check(self, value):
        self.path.write_bytes(value)
        return inspect_capture(self.path)

    def test_wrong_end_checksum(self):
        self.assertEqual(self.check(self.source[:-4] + bytes(4)), 'unreadable PNG')

    def test_private_fields_before_and_after_pixels_never_enter_report(self):
        for i, key in enumerate(catalog()):
            offset = 33 if i % 2 else -12
            data = self.source[:offset] + chunk(b'vpAg', b'fixture-note') + self.source[offset:]
            (self.folder / (key + '.png')).write_bytes(data)
        results = inspect_folder(self.folder)
        self.assertEqual(list(results.values()), ['private PNG metadata requires review'] * 4)
        self.assertNotIn('fixture-note', str(results))

    def test_embedded_time(self):
        when = struct.pack('>H5B', 2026, 12, 19, 3, 2, 1)
        self.assertEqual(self.check(self.source[:-12] + chunk(b'tIME', when) + self.source[-12:]),
                         'embedded timestamp requires review')

    def test_color_space_is_not_private_metadata(self):
        tagged = self.source[:33] + chunk(b'sRGB', bytes(1)) + self.source[33:]
        self.assertIsInstance(self.check(tagged), bytes)
        self.assertEqual(self.check(tagged), self.check(self.source))


if __name__ == '__main__':
    unittest.main()
