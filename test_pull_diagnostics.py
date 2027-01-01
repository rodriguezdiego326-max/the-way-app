import unittest
from pull_diagnostics import classify

class Diagnostics(unittest.TestCase):
    def test_categories(self):
        cases = [
            (124, "private data", "timeout_or_killed"),
            (137, "private data", "timeout_or_killed"),
            (1, "429 Too Many Requests", "registry_throttled"),
            (1, "manifest unknown", "manifest_unavailable"),
            (1, "unauthorized: credential withheld", "registry_access_denied"),
            (1, "no space left on device", "local_disk_capacity"),
            (1, "digest mismatch", "digest_verification_failed"),
            (1, "dial tcp: no such host", "network_or_registry_unavailable"),
            (1, "TLS handshake timeout", "network_or_registry_unavailable"),
            (1, "unexpected EOF", "network_or_registry_unavailable"),
            (1, "unknown raw secret", "unclassified"),
        ]
        for rc, msg, expected in cases:
            with self.subTest(expected=expected):
                self.assertEqual(classify(rc, msg), expected)
if __name__ == "__main__":
    unittest.main()
