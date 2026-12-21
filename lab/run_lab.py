#!/usr/bin/env python3
"""Run a NEW private disposable PostgreSQL cluster, never a remote DB.
Requires native initdb, pg_ctl, createdb and psql; normal non-root OS user.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parent
DB = "solapath_multilineage_lab"
PORT = "54379"  # private unique UNIX socket directory; no TCP listener
BINARIES = ("initdb", "pg_ctl", "psql", "createdb")

def clean_env():
    # Ignore inherited database destinations/configuration. Never use ambient credentials.
    return {k:v for k,v in os.environ.items() if not k.upper().startswith("PG")}

def find_bins(base: str | None):
    paths = {}
    for name in BINARIES:
        path = str(Path(base) / name) if base else shutil.which(name)
        if not path or not Path(path).is_file() or not os.access(path, os.X_OK):
            raise RuntimeError("native PostgreSQL prerequisite missing: " + name)
        paths[name] = str(Path(path).resolve())
    return paths

def result(run, expect=None):
    if expect is not None:
        if run.returncode == 0 or expect not in run.stderr:
            raise AssertionError(f"expected refusal {expect!r}; rc={run.returncode}, stderr={run.stderr}")
    elif run.returncode:
        raise AssertionError("local lab command failed: " + run.stderr)
    return run.stdout.strip()

def jlit(v):
    # Requests are generated locally from manufactured fixture values only.
    return "'" + json.dumps(v, separators=(",", ":"), ensure_ascii=True).replace("'", "''") + "'::jsonb"

class Lab:
    def __init__(self, bins, directory):
        self.bins=bins
        self.env=clean_env()
        self.path=directory
        self.data=directory/"data"
        self.sock=directory/"s"
        self.sock.mkdir(mode=0o700)
        self.started=False
        self.passes=[]
        self.sessions=[]
    def command(self, name, *args, timeout=30):
        return subprocess.run([self.bins[name], *map(str,args)], env=self.env,
                              text=True, capture_output=True, timeout=timeout)
    @property
    def connection(self):
        return ["-h",str(self.sock),"-p",PORT,"-U","postgres"]
    @property
    def psql(self):
        return [self.bins["psql"],"-X","-qAt","-v","ON_ERROR_STOP=1",
                *self.connection,"-d",DB]
    def start(self):
        if hasattr(os,"geteuid") and os.geteuid()==0:
            raise RuntimeError("initdb requires an unprivileged OS user")
        result(self.command("initdb","--no-locale","--encoding=UTF8","--auth-local=trust",
                            "--auth-host=reject","-U","postgres","-D",self.data,timeout=90))
        opts=f"-h '' -k '{self.sock}' -p {PORT} -c timezone=UTC -c statement_timeout=10000"
        result(self.command("pg_ctl","-w","-D",self.data,"-l",self.path/"server.log",
                            "-o",opts,"start",timeout=40))
        self.started=True
        result(self.command("createdb",*self.connection,DB))
        result(subprocess.run([*self.psql,"-f",str(ROOT/"operator.sql")],
                              env=self.env,text=True,capture_output=True,timeout=30))
    def close(self):
        for p in self.sessions:
            if p.poll() is None:
                p.terminate()
                try: p.wait(timeout=5)
                except subprocess.TimeoutExpired: p.kill(); p.wait()
        if self.started:
            result(self.command("pg_ctl","-w","-D",self.data,"-m","immediate","stop",timeout=30))
    def sql(self, statement, expect=None):
        return result(subprocess.run([*self.psql,"-c",statement],env=self.env,
                      text=True,capture_output=True,timeout=15),expect)
    def reset(self):
        self.sql("SELECT ml_lab.reset_fixture();")
    def snapshot(self):
        return json.loads(self.sql("SELECT ml_lab.snapshot();"))
    def proposal(self):
        return json.loads(self.sql("SELECT ml_lab.make_request();"))
    def apply(self,p,expect=None,prefix=""):
        out=self.sql(prefix+"SELECT ml_lab.apply_review("+jlit(p)+");",expect)
        return json.loads(out) if expect is None else None
    def check(self, name, fn):
        fn()
        self.passes.append(name)
        print("PASS",name,flush=True)
    def session(self, setup):
        """Keep a real, independent psql backend open until explicit COMMIT/ROLLBACK."""
        proc=subprocess.Popen(self.psql,env=self.env,text=True,bufsize=1,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        self.sessions.append(proc)
        outputs=queue.Queue()
        def read():
            for line in proc.stdout: outputs.put(line.strip())
            outputs.put(None)
        threading.Thread(target=read,daemon=True).start()
        proc.stdin.write("BEGIN;\n"+setup+"\nSELECT 'LOCK_READY';\n")
        proc.stdin.flush()
        try:
            while True:
                line=outputs.get(timeout=12)
                if line=="LOCK_READY": break
                if line is None: raise AssertionError("independent session exited before lock barrier")
        except queue.Empty as e:
            raise AssertionError("independent session did not reach lock barrier") from e
        return proc
    def finish(self,p,commit=False):
        p.stdin.write(("COMMIT;\n" if commit else "ROLLBACK;\n")+"\\q\n")
        p.stdin.flush()
        p.wait(timeout=15)
        err=p.stderr.read()
        if p.returncode: raise AssertionError("independent session failed: "+err)
    def assert_success(self,p):
        before=p["snapshot"]
        after=self.snapshot()
        assert {k:v for k,v in after.items() if k!="receipts"}=={k:v for k,v in before.items() if k!="receipts"}
        added=[r for r in after["receipts"] if r not in before["receipts"]]
        assert len(added)==1
        assert {k:added[0][k] for k in ("tx","lineage","start_at","end_at")} == p["evidence"]["current"]
        assert added[0]["source"]=="synthetic-proof"
        assert len(after["receipts"])==32
        assert all(r in after["receipts"] for r in before["receipts"])
        assert sum(r["lineage"]=="old" for r in after["receipts"])==27
        assert self.sql("SELECT count(*) FROM ml_lab.receipt WHERE start_at<=clock_timestamp() AND end_at>clock_timestamp();")=="1"
        assert self.sql("SELECT count(*) FROM ml_lab.receipt WHERE tx IN ('new-05','new-06');")=="0"
        assert self.sql("SELECT (ml_lab.old_snapshot()=(SELECT evidence FROM ml_lab.frozen_old))::text;")=="true"
    def tests(self):
        def positive():
            self.reset(); p=self.proposal()
            assert self.apply(p)=={"status":"SYNTHETIC_CURRENT_ONLY_COMMITTED","inserted":1,
                                   "historical_inserted":0,"release_authorized":False}
            self.assert_success(p)
            after=self.snapshot()
            self.apply(p,"snapshot_changed")
            assert self.snapshot()==after
        self.check("current-only commit, historical preservation, replay rejection",positive)

        def invalid_request(change,error):
            self.reset(); p=self.proposal(); before=self.snapshot()
            change(p)
            self.apply(p,error)
            assert self.snapshot()==before
        for label,change,error in [
            ("malformed extra property",lambda p:p.update(extra=1),"request_shape"),
            ("missing evidence",lambda p:p.pop("evidence"),"request_shape"),
            ("arbitrary snapshot",lambda p:p.update(snapshot={}),"snapshot_changed"),
            ("wrong session",lambda p:p.update(session="different"),"session_invalid"),
            ("old status not terminal",lambda p:p["evidence"].update(old_status=1),"proof_mismatch"),
            ("old terminal proof substitution",lambda p:p["evidence"].update(old_terminal={}),"proof_mismatch"),
            ("new status not active",lambda p:p["evidence"].update(new_status=2),"proof_mismatch"),
            ("retry null",lambda p:p["evidence"].update(new_retry=None),"proof_mismatch"),
            ("retry absent",lambda p:p["evidence"].pop("new_retry"),"proof_mismatch"),
            ("retry true",lambda p:p["evidence"].update(new_retry=True),"proof_mismatch"),
            ("grace true",lambda p:p["evidence"].update(new_grace=True),"proof_mismatch"),
            ("missing successor proof",lambda p:p["evidence"]["chain"].pop(1),"proof_mismatch"),
            ("unverified proof",lambda p:p["evidence"]["chain"][0].update(verified=False),"proof_mismatch"),
            ("revoked proof",lambda p:p["evidence"]["chain"][1].update(revoked=True),"proof_mismatch"),
            ("upgraded proof",lambda p:p["evidence"]["chain"][2].update(upgraded=True),"proof_mismatch"),
            ("wrong predecessor",lambda p:p["evidence"].update(new_predecessor={}),"proof_mismatch"),
            ("old candidate instead of current",lambda p:p["evidence"].update(current=p["evidence"]["old_terminal"]),"proof_mismatch"),
            ("stale proof",lambda p:p.update(verified_at="2000-01-01T00:00:00Z"),"proof_freshness"),
            ("future proof",lambda p:p.update(verified_at="2099-01-01T00:00:00Z"),"proof_freshness"),
            ("missing proof time",lambda p:p.update(verified_at=None),"proof_freshness"),
        ]:
            self.check(label,lambda change=change,error=error:invalid_request(change,error))

        def source_change(statement,error,fresh=True):
            self.reset(); p=self.proposal()
            self.sql(statement)
            if fresh: p=self.proposal()
            before=self.snapshot()
            self.apply(p,error)
            assert self.snapshot()==before
        for label,statement,error,fresh in [
            ("scope gate","UPDATE ml_lab.controls SET scope_verified=false","scope_or_controls",True),
            ("release gate","UPDATE ml_lab.controls SET release_open=true","scope_or_controls",True),
            ("grace gate","UPDATE ml_lab.controls SET grace_flag=true","scope_or_controls",True),
            ("binding gate","UPDATE ml_lab.controls SET binding=true","scope_or_controls",True),
            ("enforcement gate","UPDATE ml_lab.controls SET enforcement=true","scope_or_controls",True),
            ("checkout window gate","UPDATE ml_lab.controls SET windows=1","scope_or_controls",True),
            ("expired session","UPDATE ml_lab.session_state SET expires_at=clock_timestamp()-interval '1 second'","session_invalid",True),
            ("inactive session","UPDATE ml_lab.session_state SET active=false","session_invalid",True),
            ("old microsecond drift","UPDATE ml_lab.notice SET received_at=received_at+interval '1 microsecond' WHERE notice_key='old-terminal'","historical_changed",True),
            ("old receipt drift","UPDATE ml_lab.receipt SET source='different' WHERE tx='old-01'","historical_changed",True),
            ("new adverse event","UPDATE ml_lab.notice SET adverse=true WHERE notice_key='new-notice-2'","successor_conflict",True),
            ("new lifecycle event","UPDATE ml_lab.notice SET kind='refund' WHERE notice_key='new-notice-2'","successor_conflict",True),
            ("new receipt overlap","UPDATE ml_lab.receipt SET start_at=start_at-interval '1 microsecond' WHERE tx='new-02'","receipt_overlap",True),
            ("all ordinary successors elapsed","UPDATE ml_lab.receipt SET start_at=start_at-interval '60 seconds',end_at=end_at-interval '60 seconds' WHERE lineage='new'; UPDATE ml_lab.notice SET start_at=start_at-interval '60 seconds',end_at=end_at-interval '60 seconds',signed_at=signed_at-interval '60 seconds',received_at=received_at-interval '60 seconds' WHERE lineage='new'","no_current_successor",True),
            ("duplicate successor receipt reference","UPDATE ml_lab.notice SET tx='new-04' WHERE notice_key='new-notice-1'","successor_conflict",True),
            ("notice chain gap","UPDATE ml_lab.notice SET start_at=start_at+interval '1 microsecond' WHERE notice_key='new-notice-2'","successor_conflict",True),
            ("extra notice","INSERT INTO ml_lab.notice SELECT 'new-notice-extra',tx,lineage,start_at,end_at,kind,adverse,signed_at,received_at FROM ml_lab.notice WHERE notice_key='new-notice-1'","scope_count",True),
            ("same-count concurrent notice substitution committed","UPDATE ml_lab.notice SET tx='changed' WHERE notice_key='new-notice-2'","snapshot_changed",False),
            ("same-count session substitution committed","UPDATE ml_lab.session_state SET marker='new-session'","snapshot_changed",False),
            ("new receipt committed during review","INSERT INTO ml_lab.receipt SELECT tx,lineage,start_at,end_at,'device' FROM ml_lab.notice WHERE notice_key='new-notice-3'","snapshot_changed",False),
            ("existing current with regenerated request","INSERT INTO ml_lab.receipt SELECT tx,lineage,start_at,end_at,'device' FROM ml_lab.notice WHERE notice_key='new-notice-3'","current_exists",True),
        ]:
            self.check(label,lambda statement=statement,error=error,fresh=fresh:source_change(statement,error,fresh))
        def fault(name):
            self.reset(); p=self.proposal(); before=self.snapshot()
            self.apply(p,"postcondition_failed",prefix=f"SET ml_lab.writer_fault='{name}'; ")
            assert self.snapshot()==before
        for name in ("skip","old","control","notice"):
            self.check("atomic rollback writer fault "+name,lambda name=name:fault(name))
        def denied():
            self.reset(); p=self.proposal(); before=self.snapshot()
            self.apply(p,"permission denied",prefix="SET ROLE ml_lab_untrusted; ")
            assert self.snapshot()==before
        self.check("untrusted role cannot invoke operator",denied)
        def isolation():
            self.reset(); p=self.proposal(); before=self.snapshot()
            self.apply(p,"isolation_not_read_committed",prefix="BEGIN ISOLATION LEVEL REPEATABLE READ; ")
            assert self.snapshot()==before
        self.check("stale repeatable-read isolation refused",isolation)

        def busy(setup,error):
            self.reset(); p=self.proposal(); before=self.snapshot()
            holder=self.session(setup)
            try: self.apply(p,error)
            finally: self.finish(holder)
            assert self.snapshot()==before
        for label,stmt,error in [
            ("independent writer advisory lock","SELECT pg_advisory_xact_lock(732604,1701);","reconcile_busy"),
            ("uncommitted device receipt","INSERT INTO ml_lab.receipt SELECT tx,lineage,start_at,end_at,'device' FROM ml_lab.notice WHERE notice_key='new-notice-3';","could not obtain lock"),
            ("uncommitted notice write","UPDATE ml_lab.notice SET adverse=true WHERE notice_key='new-notice-1';","could not obtain lock"),
            ("uncommitted control write","UPDATE ml_lab.controls SET windows=1;","could not obtain lock"),
            ("uncommitted session write","UPDATE ml_lab.session_state SET active=false;","could not obtain lock"),
            ("uncommitted frozen archive write","UPDATE ml_lab.frozen_old SET evidence='{}';","could not obtain lock"),
        ]:
            self.check(label,lambda stmt=stmt,error=error:busy(stmt,error))
        def two_operators():
            self.reset(); p=self.proposal()
            holder=self.session("SELECT ml_lab.apply_review("+jlit(p)+");")
            try: self.apply(p,"reconcile_busy")
            finally: self.finish(holder,commit=True)
            self.assert_success(p)
            self.apply(p,"snapshot_changed")
            self.assert_success(p)
        self.check("two real connections: one commits, contender and replay refused",two_operators)
        def rollback_then_retry():
            self.reset(); p=self.proposal(); before=self.snapshot()
            holder=self.session("SELECT ml_lab.apply_review("+jlit(p)+");")
            try: self.apply(p,"reconcile_busy")
            finally: self.finish(holder,commit=False)
            assert self.snapshot()==before
            assert self.apply(p)["inserted"]==1
            self.assert_success(p)
        self.check("two real connections: rolled-back writer permits safe retry",rollback_then_retry)

def main():
    if not __debug__:
        raise RuntimeError('do not disable the test assertions')
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin",help="native PostgreSQL bin directory only")
    args=parser.parse_args()
    try: bins=find_bins(args.pg_bin)
    except RuntimeError as exc:
        print("UNAVAILABLE:",exc,file=sys.stderr)
        return 2
    with tempfile.TemporaryDirectory(prefix="solapath-ml-") as root:
        lab=Lab(bins,Path(root))
        try:
            lab.start(); lab.tests()
            print(f"PASS {len(lab.passes)}/{len(lab.passes)} planned lab cases executed")
            return 0
        finally:
            lab.close()

if __name__=="__main__":
    sys.exit(main())
