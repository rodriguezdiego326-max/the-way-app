import unittest
from copy import deepcopy
import subprocess, sys, signal
from evidence_gate import *

def fixture():
    events=[
        dict(event="publisher_connected",ms=100),
        dict(event="listener_connected",ms=200),
        dict(event="publisher_published",ms=300),
        dict(event="decoded",ms=1000,frames=40,nonzero=39),
        dict(event="decoded",ms=2000,frames=90,nonzero=89),
        dict(event="claim_acquired",ms=2500,attempt=1,pid=11),
        dict(event="claimant_killed",ms=2550,pid=11,exit=-9),
        dict(event="worker_started",ms=2600,pid=12),
    ]
    # At least a frame-count heartbeat every second until real provider cutoff.
    for ms in range(3000,16000,1000):
        f=90+((ms-2000)//1000)*50
        events.append(dict(event="decoded",ms=ms,frames=f,nonzero=f-1))
    events += [
        dict(event="publisher_disconnected",ms=15500,explicit_removal=True),
        dict(event="listener_disconnected",ms=15600,explicit_removal=True),
        dict(event="worker_verified",ms=15800,pid=12),
        dict(event="stale_reconnect_rejected",ms=16000,token_still_valid=True,definitive_rejection=True,connected=False),
        dict(event="worker_finished",ms=16500,pid=12,verified=1,exit=0),
    ]
    db=dict(exact_room_match=True,db_attempts=2,db_finished=True,old_lease_rejected=True,new_listener_denied=True,
            provider_target_absent=True,provider_active_rooms=0,db_revocation_receipts_confirmed=True,provider_publisher_revoked=True,provider_listener_revoked=True,provider_peer_removal_observed=True,provider_room_deleted_after_revokes=True,provider_no_rejoin=True,receipt_cutoffs_cover_original_tokens=True,completion_lease_attested=True,worker_pending=0,worker_expired=0,worker_overdue=0,worker_retries=0)
    cleanup={k:0 for k in CLEANUP_SCHEMA}
    cleanup.update(synthetic_users=4,fixture_users_match=True,credential_cleanup_confirmed=True,audit_preserved=True)
    return events,db,cleanup

def event(ev,name):
    return next(e for e in ev if e["event"]==name)
class Tests(unittest.TestCase):
    def setUp(self): self.ev,self.db,self.clean=fixture()
    def verify(self): return verdict(self.ev,self.db,self.clean,evidence_mode="offline")
    def reject(self):
        with self.assertRaises(EvidenceRejected): self.verify()
    def test_pass_offline_only(self):
        self.assertEqual(self.verify(),"OFFLINE_FIXTURE_PASS_NOT_HOSTED")
    def test_claimant_survives(self):
        event(self.ev,"claimant_killed")["exit"]=0; self.reject()
    def test_same_process(self):
        for name in ("worker_started","worker_verified","worker_finished"): event(self.ev,name)["pid"]=11
        self.reject()
    def test_missing_media(self):
        self.ev=[e for e in self.ev if e["event"]!="decoded"]; self.reject()
    def test_silent_media(self):
        for e in self.ev:
            if e["event"]=="decoded":e["nonzero"]=0
        self.reject()
    def test_only_before_fault(self):
        self.ev=[e for e in self.ev if e["event"]!="decoded" or e["ms"]<2500]; self.reject()
    def test_audio_gap(self):
        self.ev=[e for e in self.ev if e["event"]!="decoded" or not 6000<=e["ms"]<=10000]; self.reject()
    def test_local_stop(self):
        self.ev.insert(-1,dict(event="local_stop",ms=16100));self.reject()
    def test_timeout_not_provider_cutoff(self):
        event(self.ev,"listener_disconnected")["ms"]=180000;self.reject()
    def test_disconnect_early(self):
        e=event(self.ev,"listener_disconnected");self.ev.remove(e);e["ms"]=2510;self.ev.insert(6,e);self.reject()
    def test_cutoff_not_correlated(self):
        event(self.ev,"worker_verified")["ms"]=30000;self.reject()
    def test_stale_token_expired(self):
        event(self.ev,"stale_reconnect_rejected")["token_still_valid"]=False;self.reject()
    def test_stale_network_failure_not_rejection(self):
        event(self.ev,"stale_reconnect_rejected")["definitive_rejection"]=False;self.reject()
    def test_actual_rejoin_blocks_even_with_other_positive_flags(self):
        event(self.ev,"stale_reconnect_rejected")["connected"]=True;self.reject()
    def test_room_deletion_is_not_explicit_removal(self):
        event(self.ev,"listener_disconnected")["explicit_removal"]=False;self.reject()
    def test_independent_revocation_readbacks_required(self):
        for field in ("db_revocation_receipts_confirmed","provider_publisher_revoked","provider_listener_revoked","provider_peer_removal_observed","provider_room_deleted_after_revokes","provider_no_rejoin","receipt_cutoffs_cover_original_tokens","completion_lease_attested"):
            original=self.db[field];self.db[field]=False;self.reject();self.db[field]=original
    def test_stale_lease_not_refused(self):
        self.db["old_lease_rejected"]=False;self.reject()
    def test_manual_retries(self):
        self.db["db_attempts"]=3;self.reject()
    def test_wrong_room(self):
        self.db["exact_room_match"]=False;self.reject()
    def test_room_remaining(self):
        self.db["provider_active_rooms"]=1;self.reject()
    def test_cleanup_pending(self):
        self.clean["active_windows"]=1;self.reject()
    def test_revocation_scope_and_receipt_cleanup(self):
        for k in ("revocation_scopes","revocation_receipts"):
            self.clean[k]=1;self.reject();self.clean[k]=0
    def test_no_token_retirement(self):
        self.clean["credential_cleanup_confirmed"]=False;self.reject()
    def test_audit_lost(self):
        self.clean["audit_preserved"]=False;self.reject()
    def test_secret_field_rejected(self):
        event(self.ev,"worker_started")["token"]="not-a-real-token";self.reject()
    def test_frame_counter_invalid(self):
        event(self.ev,"decoded")["nonzero"]=999;self.reject()
    def test_duplicate_marker(self):
        self.ev.insert(1,deepcopy(self.ev[0]));self.reject()
    def test_two_verified_responses(self):
        event(self.ev,"worker_finished")["verified"]=2;self.reject()
    def test_noninteger_boolean(self):
        self.db["provider_active_rooms"]=False;self.reject()
    def test_nonhashable_event_name(self):
        self.ev[0]["event"]=[]; self.reject()
    def test_decoded_even_silent_after_cutoff(self):
        e=self.ev[-1]; self.ev.insert(-1,dict(event="decoded",ms=16400,frames=800,nonzero=739));self.reject()
    def test_real_local_process_loss(self):
        # This is a genuine OS child/kill test, not a hosted lease or media test.
        p=subprocess.Popen([sys.executable,"-c","import time;time.sleep(30)"])
        try:
            p.send_signal(signal.SIGKILL)
            self.assertEqual(p.wait(timeout=3),-9)
            q=subprocess.run([sys.executable,"-c","pass"],capture_output=True,timeout=3)
            self.assertEqual(q.returncode,0)
        finally:
            if p.poll() is None:p.kill();p.wait()
if __name__ == "__main__": unittest.main(verbosity=2)
