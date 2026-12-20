"""Additional review-only checks for public PNG chunks. Synthetic images only."""
import io
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from PIL import Image, ImageCms
from review_screens import inspect_capture


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


class PublicMetadata(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / 'synthetic.png'
        with Image.new('RGB', (1080, 2340), 'navy') as im:
            im.paste('gold', (0, 0, 200, 800))
            out = io.BytesIO()
            im.save(out, format='PNG')
            self.original = out.getvalue()

    def inspect(self, content):
        self.path.write_bytes(content)
        return inspect_capture(self.path)

    def with_chunk(self, kind, payload):
        return self.original[:33] + chunk(kind, payload) + self.original[33:]

    def test_standard_icc_profile_requires_private_review_without_logging(self):
        # Even a legitimate profile contains descriptive metadata. Never
        # claim it is unsafe by itself or automatically strip it from evidence.
        profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
        data = self.with_chunk(b'iCCP', b'Synthetic profile\0\0' + zlib.compress(profile))
        self.assertEqual(self.inspect(data), 'embedded color profile requires review')

    def test_suggested_palette_has_unreviewed_name_and_payload(self):
        palette = b'Synthetic marker\0\x08' + bytes([1, 2, 3, 255, 0, 1])
        self.assertEqual(self.inspect(self.with_chunk(b'sPLT', palette)), 'unreviewed PNG metadata requires review')

    def test_unknown_public_ancillary_chunk_must_not_qualify(self):
        self.assertEqual(self.inspect(self.with_chunk(b'aBCd', b'synthetic marker')),
                         'unreviewed PNG metadata requires review')

    def test_documented_minimal_color_and_density_chunks_are_accepted(self):
        # These fixed-format values carry color/density rather than free text.
        base = self.inspect(self.original)
        self.assertIsInstance(base, bytes)
        examples = [(b'sRGB', b'\x00'), (b'gAMA', struct.pack('>I', 45455)),
                    (b'cHRM', struct.pack('>8I', 31270,32900,64000,33000,30000,60000,15000,6000)),
                    (b'pHYs', struct.pack('>IIB', 2835, 2835, 1))]
        for kind, payload in examples:
            with self.subTest(kind=kind):
                self.assertEqual(self.inspect(self.with_chunk(kind, payload)), base)

    def test_nonstandard_length_cannot_hide_trailing_metadata(self):
        self.assertEqual(self.inspect(self.with_chunk(b'pHYs', struct.pack('>IIB', 2835,2835,1) + b'synthetic marker')),
                         'unreadable PNG')


if __name__ == '__main__':
    unittest.main()
