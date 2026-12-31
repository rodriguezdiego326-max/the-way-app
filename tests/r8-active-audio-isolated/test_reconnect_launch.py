import os,sys,shutil,subprocess,unittest,json
from pathlib import Path
from unittest.mock import patch
from supervisor import Supervisor,SCHEMA,TrialRejected,child_environment
from live_supervisor import resolve_node,command,incomplete
ROOT=Path(__file__).resolve().parent
class ReconnectLaunchTests(unittest.TestCase):
    def test_resolved_node_in_stripped_env(self):
        node=resolve_node()
        self.assertTrue(Path(node).is_absolute())
        self.assertEqual(command("reconnect",node)[0],node)
        with patch.dict(os.environ,{"R8_EPHEMERAL_ENVELOPE":"PRIVATE_FIXTURE_ONLY","GITHUB_TOKEN":"PRIVATE_FIXTURE_ONLY"}):
            result=subprocess.run([node,"-e","console.log(JSON.stringify({secret:!!process.env.R8_EPHEMERAL_ENVELOPE,github:!!process.env.GITHUB_TOKEN}))"],env=child_environment(),capture_output=True,text=True,check=True,timeout=5)
            self.assertEqual(json.loads(result.stdout),{"secret":False,"github":False})
    def test_pinned_real_sdk_signaling_under_stripped_env(self):
        # Loopback fixture only. The same sanitized subprocess environment and
        # absolute Node executable must classify both positive and negative controls.
        node=resolve_node()
        script="""import {browserConnect} from './reconnect-browser.mjs';
const expiry=Math.floor(Date.now()/1000)+600;
const token='fixture.'+Buffer.from(JSON.stringify({exp:expiry})).toString('base64url')+'.fixture';
for (const [status,body,expected] of [[404,'requested room does not exist',true],[403,'denied',false]]) {
 const r=await browserConnect({url:'',token,expiry,fixtureStatus:status,fixtureBody:body,executablePath:'/tmp/chromium'});
 if (r.event!=='rejected'||r.token_still_valid!==true||r.definitive_rejection!==expected||r.fixture_upgrades!==1||r.fixture_validations!==1)process.exit(1);
}
console.log('SANITIZED_REAL_SDK_LOCAL_FIXTURE_PASS');
"""
        r=subprocess.run([node,"--input-type=module","-e",script],cwd=ROOT,env=child_environment(),
            capture_output=True,text=True,check=True,timeout=45)
        self.assertEqual(r.stdout.strip(),"SANITIZED_REAL_SDK_LOCAL_FIXTURE_PASS")
    def test_node_child_real_process_after_independent_takeover(self):
        node=resolve_node()
        def fixture(role):
            if role=="reconnect":
                return [node,"-e","process.stdin.resume();process.stdin.on('end',()=>console.log(JSON.stringify({event:'rejected',token_still_valid:true,definitive_rejection:true})))"]
            return [sys.executable,"-u",str(ROOT/"fixture_child.py"),role]
        s=Supervisor(fixture,mode="offline")
        self.assertEqual(s.run({k:{} for k in SCHEMA})["verdict"],"OFFLINE_EVENT_GATE_PASS")
    def test_reconnect_missing_executable_fails_closed_with_reason(self):
        def fixture(role):
            if role=="reconnect":return ["/nonexistent-fixture-node"]
            return [sys.executable,"-u",str(ROOT/"fixture_child.py"),role]
        s=Supervisor(fixture,mode="offline")
        with self.assertRaises(TrialRejected) as e:s.run({k:{} for k in SCHEMA})
        report=incomplete(e.exception,s)
        self.assertEqual(report["phase"],"reconnect")
        self.assertEqual(report["reason"],"CHILD_LAUNCH")
        self.assertTrue(report["worker_finished_observed"])
        self.assertFalse(report["reconnect_observed"])
        self.assertEqual(report["verdict"],"HOSTED_TRIAL_INCOMPLETE_NO_PASS")
        self.assertTrue(all(p.poll() is not None for p in s.children.values()))
    def test_no_arbitrary_exception_or_context_information(self):
        report=incomplete(TrialRejected("PRIVATE_FIXTURE_MUST_NOT_APPEAR"),None)
        self.assertEqual(report["reason"],"OTHER_FAILURE")
        self.assertNotIn("PRIVATE_FIXTURE",json.dumps(report))
        self.assertEqual(report["phase"],"runner_admission")
    def test_unresolved_node_is_rejected(self):
        with patch("live_supervisor.shutil.which",return_value=None):
            with self.assertRaises(ValueError):resolve_node()
if __name__=="__main__":unittest.main()
