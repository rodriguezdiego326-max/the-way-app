import unittest
from gateway import authorized, key_digest, route_for, relay_command, target_url

CHURCH = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
KEY = "fixture-dedicated-test-key-12345"
PEPPER = b"fixture-only-pepper-32-bytes-long!"
HOST = "example.rtmp.livekit.cloud"
TARGET = "rtmps://" + HOST + "/live/fixture-upstream"
PATH = "live/" + CHURCH + "/" + KEY
REGISTRY = {CHURCH: {"key_digest": key_digest(PEPPER, CHURCH, KEY), "target": TARGET, "enabled": True}}

class GatewayTests(unittest.TestCase):
    def lookup(self, path):
        return route_for(path, REGISTRY, PEPPER, HOST)

    def test_church_specific_key_and_fixed_upstream(self):
        self.assertEqual(self.lookup(PATH), TARGET)
        for path in [PATH + "x", "live/" + OTHER + "/" + KEY, PATH + "/extra", PATH + "?secret=foo", "live/" + CHURCH + "/short"]:
            with self.assertRaises(ValueError):
                self.lookup(path)

    def test_wrong_key_and_disabled_church_fail_closed(self):
        disabled = {CHURCH: dict(REGISTRY[CHURCH], enabled=False)}
        with self.assertRaises(ValueError):
            route_for(PATH, disabled, PEPPER, HOST)
        self.assertNotIn(KEY, REGISTRY[CHURCH]["key_digest"])
        self.assertNotEqual(key_digest(PEPPER, CHURCH, KEY), key_digest(PEPPER, OTHER, KEY))

    def test_only_push_and_internal_relay_read_allowed(self):
        for action, protocol, ip, expected in [
            ("publish", "rtmp", "203.0.113.1", True),
            ("read", "rtmp", "127.0.0.1", False),
            ("read", "rtsp", "203.0.113.1", False),
            ("read", "rtsp", "127.0.0.1", True),
            ("publish", "rtsp", "127.0.0.1", False),
            ("api", "rtmp", "127.0.0.1", False),
        ]:
            self.assertEqual(authorized(dict(action=action, protocol=protocol, ip=ip, path=PATH), self.lookup), expected)
        self.assertFalse(authorized(dict(action="publish", protocol="rtmp", path=PATH, query="token=x"), self.lookup))
        self.assertFalse(authorized(dict(action="publish", protocol="rtmp", path=PATH), lambda _: 1/0))

    def test_reject_untrusted_destination(self):
        for url in ["rtmp://"+HOST+"/live/key", "rtmps://evil.example/live/key", "rtmps://"+HOST+"@evil.example/live/key", "rtmps://"+HOST+"/live/key?token=x", "rtmps://"+HOST+":22/live/key", "rtmps://127.0.0.1/live/key", "rtmps://"+HOST+"/live/../key"]:
            with self.assertRaises(ValueError):
                target_url(url, HOST)
        self.assertEqual(target_url("rtmp://127.0.0.1:1938/live/sink", "", True), "rtmp://127.0.0.1:1938/live/sink")

    def test_relay_audio_only_no_shell(self):
        cmd = relay_command(PATH, TARGET)
        self.assertEqual(cmd[cmd.index("-map")+1], "0:a:0")
        self.assertIn("-vn", cmd)
        self.assertEqual(cmd[-1], TARGET)
        with self.assertRaises(ValueError):
            relay_command(PATH+";exit", TARGET)

if __name__ == "__main__":
    unittest.main()
