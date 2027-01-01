import unittest
from datetime import datetime,timezone
from retry_after import delay
from pull_diagnostics import classify
class Local(unittest.TestCase):
    def test_retry(self):
        now=datetime(2027,1,1,0,0,0,tzinfo=timezone.utc)
        self.assertEqual(delay("no retry info",now),0)
        self.assertEqual(delay("Retry-After: 82",now),82)
        self.assertEqual(delay("Retry-After: Fri, 01 Jan 2027 00:02:00 GMT",now),120)
        self.assertEqual(delay("Retry-After: Fri, 01 Jan 2027 00:02:00 GMT\nRetry-After: 150",now),150)
        self.assertEqual(delay("Retry-After: invalid",now),86400)
        self.assertEqual(delay("Retry-After: 999999999",now),86400)
    def test_rate_signals(self):
        self.assertEqual(classify(1,"HTTP status code 429"),"registry_throttled")
        self.assertEqual(classify(1,"429 Too Many Requests"),"registry_throttled")
        self.assertEqual(classify(1,"digest mismatch sha256:abc429dead"),"digest_verification_failed")
        self.assertEqual(classify(1,"random sha256:abc429dead"),"unclassified")
if __name__=="__main__":unittest.main()
