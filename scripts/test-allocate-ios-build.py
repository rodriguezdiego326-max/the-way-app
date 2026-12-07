import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("allocator", Path(__file__).with_name("allocate-ios-build.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class NumberingTests(unittest.TestCase):
    def test_minimum(self):
        self.assertEqual(mod.choose_number("226","224","200"),226)
    def test_apple_ahead(self):
        self.assertEqual(mod.choose_number("226","271","252"),272)
    def test_project_counter(self):
        self.assertEqual(mod.choose_number("226","224","252"),252)
    def test_bad_apple_response(self):
        for bad in ("", "None", "error", "0", "225.1"):
            with self.assertRaises(ValueError):
                mod.choose_number("226",bad,"252")
    def test_exact_bundle(self):
        payload=[{"id":"123","attributes":{"bundleId":"com.rfgforge.solapath"}},
                 {"id":"124","attributes":{"bundleId":"com.rfgforge.solapath.extension"}}]
        self.assertEqual(mod.app_id(payload,"com.rfgforge.solapath"),"123")
        self.assertEqual(mod.app_id({"data":payload},"com.rfgforge.solapath"),"123")
        with self.assertRaises(ValueError):
            mod.app_id(payload,"missing")
        with self.assertRaises(ValueError):
            mod.app_id(payload+payload,"com.rfgforge.solapath")
    def test_rewrite(self):
        source="\tCURRENT_PROJECT_VERSION = 225;\n\tMARKETING_VERSION = 0.3.1;\n\tCURRENT_PROJECT_VERSION = 225;\n"
        self.assertEqual(mod.replace_project_version(source,226).count("CURRENT_PROJECT_VERSION = 226;"),2)
        self.assertIn("MARKETING_VERSION = 0.3.1;",mod.replace_project_version(source,226))
        with self.assertRaises(ValueError):
            mod.replace_project_version("CURRENT_PROJECT_VERSION = 225;",226)

if __name__ == "__main__":
    unittest.main()
