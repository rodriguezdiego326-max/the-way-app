import contextlib, io, json, os, sys, unittest
from pathlib import Path
from unittest.mock import patch
import live_child, live_supervisor
from evidence_gate import EvidenceRejected
from failure_diagnostic import summary, WORKER_CODES
from supervisor import Supervisor, TrialRejected, SCHEMA, validate_event

ROOT=Path(__file__).parent
PENDING={"outcome":"configured","counts":{"pending":1,"expired":0,"overdue":0,"retries":0}}
ZERO={"outcome":"configured","counts":{"pending":0,"expired":0,"overdue":0,"retries":0}}
VERIFIED={"outcome":"verified"}
SECRET="FAKE_SECRET_NEVER_PRINT_H8_123"

class DiagnosticTests(unittest.TestCase):
    def report(self, exc, **kwargs):
        args=dict(stage="recovering",role="worker",observed=[])
        args.update(kwargs)
        return summary(exc,trial_type=TrialRejected,**args)
    def test_known_worker_and_gate_codes(self):
        for code in WORKER_CODES:
            self.assertEqual(self.report(TrialRejected(code))["failure_code"],code)
        r=self.report(EvidenceRejected("STALE_RECONNECT_UNPROVEN"),stage="evidence_gate")
        self.assertEqual(r["failure_code"],"STALE_RECONNECT_UNPROVEN")
        self.assertEqual(r["verdict"],"HOSTED_TRIAL_INCOMPLETE_NO_PASS")
    def test_untrusted_exception_does_not_leak(self):
        for exc in (ValueError(SECRET),OSError(SECRET),TrialRejected(SECRET),
                    EvidenceRejected(SECRET),TrialRejected({"token":SECRET}),
                    TrialRejected("AUDIO_GAP",SECRET),RuntimeError(SECRET)):
            r=self.report(exc,role=SECRET,stage=SECRET,observed=[
                {"event":"decoded","frames":123,"token":SECRET},
                {"event":SECRET},{"event":[SECRET]},SECRET])
            self.assertEqual(r["failure_code"],"UNCLASSIFIED")
            self.assertEqual(r["stage"],"unknown")
            self.assertEqual(r["role"],"none")
            self.assertEqual(r["observed_events"],["decoded"])
            self.assertNotIn(SECRET,json.dumps(r))
    def test_worker_reason_schema_does_not_accept_raw_text(self):
        with self.assertRaisesRegex(TrialRejected,"WORKER_FINAL_HEALTH_NONZERO"):
            validate_event("worker",{"event":"error","reason":"WORKER_FINAL_HEALTH_NONZERO"})
        for role,event in (
            ("worker",{"event":"error","reason":SECRET}),
            ("worker",{"event":"error","reason":["WORKER_SCOPE"]}),
            ("worker",{"event":"error","reason":"WORKER_SCOPE","raw":SECRET}),
            ("listener",{"event":"error","reason":"WORKER_SCOPE"}),
        ):
            with self.assertRaisesRegex(TrialRejected,"CHILD_SCHEMA"):
                validate_event(role,event)
    def worker_result(self, calls):
        out=io.StringIO()
        with patch.object(live_child,"control_config"),patch.object(live_child,"call",side_effect=calls),patch.object(live_child.time,"sleep"),contextlib.redirect_stdout(out):
            live_child.worker({})
        return [json.loads(line) for line in out.getvalue().splitlines()]
    def test_worker_success_unmodified(self):
        self.assertEqual(self.worker_result([(200,PENDING),(200,VERIFIED),(200,ZERO)]),
                         [{"event":"verified"},{"event":"healthy"}])
    def test_final_health_nonzero(self):
        with self.assertRaises(ValueError):
            self.worker_result([(200,PENDING),(200,VERIFIED),(200,PENDING)])
        self.assertEqual(live_child.worker_phase,"WORKER_FINAL_HEALTH_NONZERO")
    def test_final_health_wrong_response(self):
        with self.assertRaises(ValueError):
            self.worker_result([(200,PENDING),(200,VERIFIED),(403,{"error":SECRET})])
        self.assertEqual(live_child.worker_phase,"WORKER_FINAL_HEALTH_RESPONSE")
    def test_final_health_transport_error(self):
        with self.assertRaises(OSError):
            self.worker_result([(200,PENDING),(200,VERIFIED),OSError(SECRET)])
        self.assertEqual(live_child.worker_phase,"WORKER_FINAL_HEALTH_REQUEST")
    def test_worker_run_refused(self):
        with self.assertRaises(ValueError):
            self.worker_result([(200,PENDING),(403,{"error":SECRET})])
        self.assertEqual(live_child.worker_phase,"WORKER_RUN_RESPONSE")
    def test_runner_refuses_before_launch_and_keeps_secret_out_of_stdout(self):
        with patch.dict(os.environ,{"R8_EPHEMERAL_ENVELOPE":SECRET},clear=True):
            with patch.object(live_supervisor,"Supervisor") as factory:
                out=io.StringIO()
                with contextlib.redirect_stdout(out):rc=live_supervisor.main()
                self.assertEqual(rc,1);factory.assert_not_called()
                self.assertNotIn("R8_EPHEMERAL_ENVELOPE",os.environ)
                self.assertNotIn(SECRET,out.getvalue())
                r=json.loads(out.getvalue())
                self.assertEqual(r["stage"],"runner_authority")
                self.assertEqual(r["verdict"],"HOSTED_TRIAL_INCOMPLETE_NO_PASS")
    def test_real_local_worker_failure_retains_claimant_kill_and_worker_stage(self):
        # No actual external calls. Fixture peer/claimant processes only.
        def command(role):
            if role=="worker":
                return [sys.executable,"-u","-c",
                    'import json,sys,time;sys.stdin.readline();time.sleep(.2);print(json.dumps({"event":"error","reason":"WORKER_FINAL_HEALTH_NONZERO"}),flush=True)']
            return [sys.executable,"-u",str(ROOT/"fixture_child.py"),role]
        s=Supervisor(command,mode="offline")
        with self.assertRaisesRegex(TrialRejected,"WORKER_FINAL_HEALTH_NONZERO") as ctx:
            s.run({r:{} for r in SCHEMA})
        r=self.report(ctx.exception,stage=s.diagnostic_stage,role=s.diagnostic_role,observed=s.events)
        self.assertEqual(r["stage"],"recovering");self.assertEqual(r["role"],"worker")
        self.assertIn("claimant_killed",r["observed_events"])
        self.assertIn("worker_started",r["observed_events"])
        self.assertNotIn("worker_finished",r["observed_events"])
        self.assertTrue(all(p.poll() is not None for p in s.children.values()))

if __name__=="__main__":unittest.main()
