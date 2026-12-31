import json,sys,unittest
from pathlib import Path
from supervisor import Supervisor,SCHEMA,TrialRejected,validate_event
ROOT=Path(__file__).parent
class SupervisorTests(unittest.TestCase):
    def test_real_offline_child_kill_and_independent_process(self):
        obj=Supervisor(lambda role:[sys.executable,"-u",str(ROOT/"fixture_child.py"),role],mode="offline")
        r=obj.run({k:{} for k in SCHEMA}); self.assertEqual(r["verdict"],"OFFLINE_EVENT_GATE_PASS")
        e={i["event"]:i for i in r["events"] if i["event"]!="decoded"}
        self.assertEqual(e["claimant_killed"]["exit"],-9)
        self.assertNotEqual(e["claimant_killed"]["pid"],e["worker_started"]["pid"])
        self.assertTrue(all(p.poll() is not None for p in obj.children.values()))
    def test_unknown_role_event_is_not_admitted(self):
        with self.assertRaises(TrialRejected):validate_event("publisher",{"event":"claimed","attempt":1})
    def test_secret_payload_is_not_admitted(self):
        with self.assertRaises(TrialRejected):validate_event("listener",{"event":"decoded","frames":3,"nonzero":2,"token":"dummy"})
    def test_float_not_integer(self):
        with self.assertRaises(TrialRejected):validate_event("listener",{"event":"decoded","frames":1.5,"nonzero":1})
    def test_local_abort_is_not_provider_cutoff(self):
        with self.assertRaises(TrialRejected):validate_event("listener",{"event":"deadline"})
    def test_missing_config_never_launches(self):
        obj=Supervisor(lambda role:[],mode="offline")
        with self.assertRaises(TrialRejected):obj.run({})
        self.assertFalse(obj.children)
    def test_early_exit_cleans_children(self):
        obj=Supervisor(lambda role:[sys.executable,"-c","pass"],mode="offline")
        with self.assertRaises(TrialRejected):obj.run({k:{} for k in SCHEMA})
        self.assertTrue(all(p.poll() is not None for p in obj.children.values()))
if __name__=="__main__":unittest.main()
