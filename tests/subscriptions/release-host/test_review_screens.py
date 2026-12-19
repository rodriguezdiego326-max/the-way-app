"""Offline tests, with disposable pattern fixtures only."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import json
from PIL.PngImagePlugin import PngInfo

from PIL import Image

from review_screens import EVIDENCE, catalog, inspect_folder, inspect_capture


class Captures(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.paths = [self.dir / (k + '.png') for k in catalog()]

    def pattern(self, index=0, size=(1206, 2622), alpha=255):
        im = Image.new('RGBA', size, (20, 50, 70, 255))
        im.putpixel((index, 2), (200, 60, 10, alpha))
        im.save(self.paths[index])

    def test_catalog_and_missing(self):
        self.assertEqual(set(catalog()), {'6840272143','6840272973','6840273137','6840273488'})
        self.assertEqual(list(inspect_folder(self.dir).values()), ['missing or linked file'] * 4)

    def test_four_unique_still_require_visual_review(self):
        for i in range(4):
            self.pattern(i, (2622, 1206) if i % 2 else (1206, 2622))
        self.assertEqual(list(inspect_folder(self.dir).values()), ['visual review needed'] * 4)

    def test_reused_image_flags_both(self):
        self.pattern()
        self.paths[1].write_bytes(self.paths[0].read_bytes())
        self.assertEqual(sum(v.startswith('repeated') for v in inspect_folder(self.dir).values()), 2)

    def test_wrong_app_and_group(self):
        for key in ('id', 'bundleId', 'groupId', 'groupUrl'):
            data = json.loads(EVIDENCE.read_text())
            data['app'][key] += '0'
            with self.subTest(key=key), self.assertRaises(ValueError):
                catalog(data)

    def test_misassigned_filenames_and_terms(self):
        for key in ('productId', 'duration', 'level', 'url', 'appleId'):
            data = json.loads(EVIDENCE.read_text())
            first, last = data['products'][0], data['products'][-1]
            first[key], last[key] = last[key], first[key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                catalog(data)
        data['products'][0] = data['products'][1]
        with self.assertRaises(ValueError):
            catalog(data)

    def test_embedded_text_never_returned(self):
        info = PngInfo()
        info.add_itxt('Comment', 'private fixture')
        self.pattern()
        with Image.open(self.paths[0]) as image:
            image.save(self.paths[1], pnginfo=info)
        self.assertEqual(inspect_capture(self.paths[1]), 'embedded text requires review')

    def test_embedded_device_details_do_not_reach_report(self):
        self.pattern()
        private = Image.Exif()
        private[271] = 'private fixture device'
        private[315] = 'private fixture author'
        with Image.open(self.paths[0]) as im:
            im.save(self.paths[1], exif=private)
        self.assertIn('metadata requires review', inspect_capture(self.paths[1]))
        self.assertNotIn('private fixture', json.dumps(inspect_folder(self.dir)))

    def test_extra_bytes_and_concatenated_images(self):
        self.pattern()
        img = self.paths[0].read_bytes()
        for extra in (b'private fixture', img):
            self.paths[1].write_bytes(img + extra)
            self.assertEqual(inspect_capture(self.paths[1]), 'extra content after image')
        self.paths[2].write_bytes(img[:-1])
        self.assertEqual(inspect_capture(self.paths[2]), 'unreadable PNG')

    def test_rgb_color_key_transparency(self):
        self.pattern()
        with Image.open(self.paths[0]) as im:
            im.convert('RGB').save(self.paths[1], transparency=(200, 60, 10))
        self.assertEqual(inspect_capture(self.paths[1]), 'transparent pixels')

    def test_link_is_not_a_capture(self):
        self.pattern()
        self.paths[1].symlink_to(self.paths[0])
        self.assertEqual(inspect_capture(self.paths[1]), 'missing or linked file')

    def test_animated_capture(self):
        self.pattern()
        self.pattern(1)
        with Image.open(self.paths[0]) as a, Image.open(self.paths[1]) as b:
            a.save(self.paths[2],save_all=True,append_images=[b],duration=100)
        self.assertEqual(inspect_capture(self.paths[2]), 'animated container requires review')

    def test_wrong_size(self):
        self.pattern(size=(30, 42))
        self.assertIn('size', inspect_capture(self.paths[0]))

    def test_non_opaque(self):
        self.pattern(alpha=0)
        self.assertIn('transparent', inspect_capture(self.paths[0]))

    def test_single_color(self):
        Image.new('RGB', (1206, 2622)).save(self.paths[0])
        self.assertEqual(inspect_capture(self.paths[0]), 'blank image')

    def test_corrupt(self):
        self.paths[0].write_bytes(b'not a picture')
        self.assertEqual(inspect_capture(self.paths[0]), 'unreadable PNG')


if __name__ == '__main__':
    unittest.main()
