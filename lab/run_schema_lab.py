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

SESSION="'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid"
PREFIX="billing_candidate."
def run_cases(lab):
    def reset(): lab.sql("SELECT billing_candidate.ml_lab_reset();")
    def proposal(): return json.loads(lab.sql("SELECT billing_candidate.ml_lab_proposal();"))
    def snapshot():
        return json.loads(lab.sql("SELECT billing_candidate.ml_snapshot("+SESSION+")-'checkedAt';"))
    def call(p): return "SELECT billing_candidate.apply_multilineage_current_review("+jlit(p)+","+SESSION+");"
    def apply(p,expect=None,pre=""):
        out=lab.sql(pre+call(p),expect)
        return json.loads(out) if expect is None else None
    def success(p):
        prior={k:v for k,v in p["snapshot"].items() if k!="checkedAt"}
        after=snapshot()
        assert {k:v for k,v in after.items() if k!="receipts"}=={k:v for k,v in prior.items() if k!="receipts"}
        assert len(after["receipts"])==len(prior["receipts"])+1==32
        assert all(r in after["receipts"] for r in prior["receipts"])
        added=[r for r in after["receipts"] if r not in prior["receipts"]]
        assert len(added)==1 and added[0]["transaction_id"]=="2007" and added[0]["original_id"]=="200"
        assert all(r["transaction_id"] not in ("2005","2006") for r in after["receipts"])
        assert sum(r["original_id"]=="100" for r in after["receipts"])==27
        status=json.loads(lab.sql("SELECT billing_candidate.customer_sandbox('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',"+SESSION+",NULL);"))
        assert status["plan"]=="family" and status["checkoutEnabled"] is False
    def positive():
        reset();p=proposal()
        assert apply(p)=={"status":"review_current_only","inserted":1,"historical_inserted":0,"distribution_allowed":False}
        success(p);after=snapshot();apply(p,"snapshot_or_freshness");assert snapshot()==after
    lab.check("actual source writer: one current receipt, exact prior rows, checkout paused, replay refused",positive)
    def invalid(change,error):
        reset();p=proposal();before=snapshot();change(p);apply(p,error);assert snapshot()==before
    for label,change,error in [
        ("wrong terminal status",lambda p:p["oldStatus"].update(code=1),"terminal_or_anchor_proof"),
        ("old retry absent",lambda p:p["oldStatus"]["renewal"].pop("retry"),"terminal_or_anchor_proof"),
        ("old retry null",lambda p:p["oldStatus"]["renewal"].update(retry=None),"terminal_or_anchor_proof"),
        ("old terminal transaction mismatch",lambda p:p["oldStatus"]["transaction"].update(transaction="1111"),"terminal_or_anchor_proof"),
        ("old grace evidence",lambda p:p["oldStatus"]["renewal"].update(graceDeadline=1),"terminal_or_anchor_proof"),
        ("anchor mismatch",lambda p:p["anchor"].update(transaction="2010"),"terminal_or_anchor_proof"),
        ("anchor unverified",lambda p:p["anchor"].update(verified=False),"terminal_or_anchor_proof"),
        ("wrong successor lineage",lambda p:p["chain"][0].update(original="100"),"chain_conflict"),
        ("noncontiguous successor",lambda p:p["chain"][1].update(purchase=p["chain"][1]["purchase"]+1),"chain_conflict"),
        ("elapsed successor proof absent",lambda p:p["chain"].pop(0),"chain_shape"),
        ("successor revocation",lambda p:p["chain"][0].update(revoked=True),"chain_conflict"),
        ("successor upgraded",lambda p:p["chain"][1].update(upgraded=True),"chain_conflict"),
        ("wrong successor receipt account",lambda p:p["chain"][2].update(account="cccccccc-cccc-4ccc-8ccc-cccccccccccc"),"chain_conflict"),
        ("new status inactive",lambda p:p["newStatus"].update(code=2),"fresh_current_status"),
        ("new retry null",lambda p:p["newStatus"]["renewal"].update(retry=None),"fresh_current_status"),
        ("new retry absent",lambda p:p["newStatus"]["renewal"].pop("retry"),"fresh_current_status"),
        ("new retry true",lambda p:p["newStatus"]["renewal"].update(retry=True),"fresh_current_status"),
        ("new signed grace not null",lambda p:p["newStatus"]["renewal"].update(graceDeadline=1),"fresh_current_status"),
        ("independent current transaction mismatch",lambda p:p["newStatus"]["transaction"].update(transaction="2010"),"fresh_current_status"),
        ("old status signature time stale",lambda p:p["oldStatus"]["transaction"].update(signed=p["started"]-61000),"terminal_or_anchor_proof"),
        ("new signed renewal stale",lambda p:p["newStatus"]["renewal"].update(signed=p["started"]-61000),"fresh_current_status"),
        ("deadline stale",lambda p:p.update(started=p["started"]-61000),"snapshot_or_freshness"),
        ("status read predates chain",lambda p:p["reads"].update(newStatus=p["started"]-1),"read_order"),
    ]: lab.check(label,lambda change=change,error=error:invalid(change,error))
    def drift(statement,error,fresh=False):
        reset();p=proposal();lab.sql(statement)
        if fresh:p=proposal()
        before=snapshot();apply(p,error);assert snapshot()==before
    for label,sql,error,fresh in [
        ("microsecond old recorded_at drift","UPDATE billing_candidate.customer_sandbox_receipts SET recorded_at=recorded_at+interval '1 microsecond' WHERE transaction_id='1001'","frozen_history_changed",True),
        ("microsecond old received_at drift","UPDATE billing_candidate.notification_inbox SET received_at=received_at+interval '1 microsecond' WHERE transaction_id='1101'","frozen_history_changed",True),
        ("old payload substitution","UPDATE billing_candidate.notification_inbox SET payload_hash=repeat('d',64) WHERE transaction_id='1101'","frozen_history_changed",True),
        ("queue drift after review","UPDATE billing_candidate.notification_inbox SET attempts=1 WHERE transaction_id='2007'","snapshot_or_freshness",False),
        ("session revocation after review","UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second'","snapshot_or_freshness",False),
        ("expired session with refreshed snapshot","UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second'","scope_or_controls",True),
        ("binding toggle refused","UPDATE billing_candidate.purchase_binding_config SET enabled=true","scope_or_controls",True),
        ("enforcement toggle refused","UPDATE billing_candidate.feature_enforcement_config SET enabled=true","scope_or_controls",True),
        ("grace toggle refused","UPDATE billing_candidate.grace_config SET enabled=true","scope_or_controls",True),
        ("checkout window refused","INSERT INTO billing_candidate.customer_sandbox_window VALUES(true,clock_timestamp(),clock_timestamp()+interval '1 minute')","scope_or_controls",True),
        ("foreign receipt sharing lineage","UPDATE billing_candidate.customer_sandbox_receipts SET account_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' WHERE transaction_id='2001'","foreign_or_alien",True),
        ("alien environment notice","UPDATE billing_candidate.notification_inbox SET environment='Other' WHERE transaction_id='2007'","foreign_or_alien",True),
        ("new adverse lifecycle notice","UPDATE billing_candidate.notification_inbox SET notification_type='REFUND' WHERE transaction_id='2007'","adverse_event",True),
        ("new retry evidence","INSERT INTO billing_candidate.sandbox_retry_evidence SELECT environment,notification_id,'retry' FROM billing_candidate.notification_inbox WHERE transaction_id='2007'","chain_conflict",True),
        ("new signed grace evidence","INSERT INTO billing_candidate.sandbox_family_grace SELECT environment,notification_id,transaction_id,signed_at,clock_timestamp()+interval '1 minute' FROM billing_candidate.notification_inbox WHERE transaction_id='2007'","scope_or_controls",True),
        ("cross-lineage period overlap","UPDATE billing_candidate.customer_sandbox_receipts SET purchased_at=(SELECT max(expires_at)-interval '1 second' FROM billing_candidate.customer_sandbox_receipts WHERE original_id='100') WHERE transaction_id='2001'","active_or_overlap",True),
    ]: lab.check(label,lambda sql=sql,error=error,fresh=fresh:drift(sql,error,fresh))
    for role in ("anon","authenticated","service_role"):
        def denied(role=role):
            reset();p=proposal();before=snapshot();apply(p,"permission denied",pre="SET ROLE "+role+"; ");assert snapshot()==before
        lab.check(role+" denied private operator",denied)
    def busy(sql,err):
        reset();p=proposal();before=snapshot();h=lab.session(sql)
        try:apply(p,err)
        finally:lab.finish(h)
        assert snapshot()==before
    for label,sql,err in [
        ("actual writer advisory lock","SELECT pg_advisory_xact_lock(732604,1701);","reconcile_busy"),
        ("receipt writer source lock","LOCK TABLE billing_candidate.customer_sandbox_receipts IN ROW EXCLUSIVE MODE;","could not obtain lock"),
        ("notice writer source lock","UPDATE billing_candidate.notification_inbox SET attempts=2 WHERE transaction_id='2007';","could not obtain lock"),
        ("retry source lock","LOCK TABLE billing_candidate.sandbox_retry_evidence IN ROW EXCLUSIVE MODE;","could not obtain lock"),
        ("grace evidence source lock","LOCK TABLE billing_candidate.sandbox_family_grace IN ROW EXCLUSIVE MODE;","could not obtain lock"),
        ("session source lock","UPDATE auth.sessions SET not_after=clock_timestamp();","could not obtain lock"),
        ("private frozen policy lock","LOCK TABLE billing_candidate.multilineage_review_policy IN ROW EXCLUSIVE MODE;","could not obtain lock"),
    ]:lab.check(label,lambda sql=sql,err=err:busy(sql,err))
    def two():
        reset();p=proposal();before=snapshot();h=lab.session(call(p))
        try:assert snapshot()==before;apply(p,"reconcile_busy")
        finally:lab.finish(h,commit=True)
        success(p);apply(p,"snapshot_or_freshness")
    lab.check("two sessions: actual receipt writer commit invisible until transaction commits, replay refused",two)
    def rollback():
        reset();p=proposal();before=snapshot();h=lab.session(call(p))
        try:apply(p,"reconcile_busy")
        finally:lab.finish(h,commit=False)
        assert snapshot()==before;apply(p);success(p)
    lab.check("two sessions: rolled back real writer leaves no receipt and safe retry passes",rollback)
    def poison(table,stmt):
        reset();p=proposal();before=snapshot()
        lab.sql("CREATE FUNCTION billing_candidate.ml_lab_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN "+stmt+"; RETURN NEW; END $$; CREATE TRIGGER ml_fault AFTER INSERT ON billing_candidate.customer_sandbox_receipts FOR EACH ROW EXECUTE FUNCTION billing_candidate.ml_lab_fault();")
        try:apply(p,"writer_postcondition");assert snapshot()==before
        finally:lab.sql("DROP TRIGGER ml_fault ON billing_candidate.customer_sandbox_receipts; DROP FUNCTION billing_candidate.ml_lab_fault();")
    lab.check("real writer rollback on old receipt corruption",lambda:poison("receipt","UPDATE billing_candidate.customer_sandbox_receipts SET recorded_at=recorded_at+interval '1 microsecond' WHERE transaction_id='1001'"))
    lab.check("real writer rollback on queue control drift",lambda:poison("control","UPDATE billing_candidate.feature_enforcement_config SET enabled=true"))
    lab.check("real writer rollback on old notice corruption",lambda:poison("notice","UPDATE billing_candidate.notification_inbox SET received_at=received_at+interval '1 microsecond' WHERE transaction_id='1101'"))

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
            lab.start(); run_cases(lab)
            print(f"PASS {len(lab.passes)}/{len(lab.passes)} planned lab cases executed")
            return 0
        finally:
            lab.close()

if __name__=="__main__":
    sys.exit(main())
