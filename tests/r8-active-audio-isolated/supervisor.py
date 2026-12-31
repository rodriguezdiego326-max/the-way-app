"""Bounded one-shot supervisor; no live authorization is issued by this code.

Each child receives only its own scoped JSON input over stdin. Its stdout is
bounded, parsed against a fixed schema and never reproduced verbatim. All
timing evidence is assigned by this process using one monotonic clock.
"""
import json, os, queue, signal, subprocess, sys, threading, time
from pathlib import Path
from evidence_gate import check_events, EvidenceRejected
from failure_diagnostic import WORKER_CODES

ROOT=Path(__file__).resolve().parent
SCHEMA={
 "publisher":{"connected":(), "published":(), "disconnected":("explicit_removal",), "error":(), "deadline":()},
 "listener":{"connected":(), "decoded":("frames","nonzero"), "disconnected":("explicit_removal",), "error":(), "unexpected_track":(), "deadline":()},
 "claimant":{"claimed":("attempt",), "error":()},
 "worker":{"verified":(), "healthy":(), "error":()},
 "reconnect":{"rejected":("token_still_valid","definitive_rejection","connected"), "error":()},
}
class TrialRejected(Exception): pass

def child_environment():
    return {"PATH":os.defpath,"LANG":"C.UTF-8","PYTHONUNBUFFERED":"1"}

def demand(ok,reason):
    if not ok: raise TrialRejected(reason)

def validate_event(role,value):
    demand(type(value) is dict and type(value.get("event")) is str,"CHILD_MESSAGE")
    name=value["event"]; fields=SCHEMA[role].get(name)
    if role=="worker" and name=="error" and set(value)=={"event","reason"}:
        reason=value["reason"]
        demand(type(reason) is str and reason in WORKER_CODES,"CHILD_SCHEMA")
        raise TrialRejected(reason)
    demand(fields is not None and set(value)=={"event",*fields},"CHILD_SCHEMA")
    for k in fields:
        demand(type(value[k]) is (bool if role=="reconnect" or k=="explicit_removal" else int),"CHILD_FIELD")
    demand(name not in ("error","deadline","unexpected_track"),"CHILD_ABORT")
    return name

class Supervisor:
    def __init__(self,command,*,mode,cap=180):
        demand(mode in ("offline","hosted") and 1<=cap<=180,"MODE")
        self.command=command; self.mode=mode; self.cap=cap
        self.children={}; self.events=[]; self.q=queue.Queue(maxsize=256)
        self.start=time.monotonic()
        self.diagnostic_stage="supervisor_setup"; self.diagnostic_role=None
    def ms(self): return int((time.monotonic()-self.start)*1000)
    def record(self,name,**fields):
        ms=self.ms()
        demand(ms<=self.cap*1000,"MEDIA_DEADLINE")
        self.events.append(dict(event=name,ms=ms,**fields))
    def launch(self,role,cfg):
        self.diagnostic_role=role
        demand(role not in self.children,"REPEAT_CHILD")
        # Drop the parent environment entirely, including GitHub tokens,
        # runner context, user env vars, debug settings and trial envelope.
        env=child_environment()
        try:
            p=subprocess.Popen(self.command(role),stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,env=env,start_new_session=True,bufsize=0)
        except OSError:
            raise TrialRejected("CHILD_LAUNCH") from None
        self.children[role]=p
        try:
            p.stdin.write(json.dumps(cfg,separators=(",",":")).encode()+b"\n");p.stdin.close()
        except Exception: raise TrialRejected("CHILD_INPUT")
        def read():
            # Bounded binary readline; no raw child error or log goes to output.
            try:
                while True:
                    line=p.stdout.readline(1025)
                    if not line:break
                    if len(line)>1024 or not line.endswith(b"\n"):
                        self.q.put((role,{"event":"error"},self.ms()),timeout=1);break
                    try:data=json.loads(line)
                    except Exception:data={"event":"error"}
                    self.q.put((role,data,self.ms()),timeout=1)
            except Exception:
                try:self.q.put((role,{"event":"error"},self.ms()),timeout=1)
                except queue.Full:pass
            finally:
                try:self.q.put((role,None,self.ms()),timeout=1)
                except queue.Full:pass
        threading.Thread(target=read,daemon=True).start()
        return p
    def take(self,timeout):
        remain=(self.cap*1000-self.ms())/1000
        if remain<=0:raise TrialRejected("MEDIA_DEADLINE")
        try:return self.q.get(timeout=min(timeout,remain))
        except queue.Empty:raise TrialRejected("EVENT_TIMEOUT")
    def run(self,configs):
        demand(set(configs)==set(SCHEMA),"MISSING_CONFIG")
        flags=set(); prev=(0,0); samples=[]; verified=0; healthy=False; exited={}
        try:
            self.launch("listener",configs["listener"])
            self.launch("publisher",configs["publisher"])
            stage="waiting_audio"; stage_time=self.ms()
            while True:
                # An event must arrive every 4s during live audio; initial
                # WebRTC connection is allowed 25s, bounded by the overall cap.
                if stage=="waiting_audio" and not samples:wait=25
                elif stage=="reconnect":wait=22
                elif stage=="recovering" and {"publisher_disconnected","listener_disconnected"}<=flags:wait=45
                else:wait=4
                self.diagnostic_stage=stage; self.diagnostic_role=None
                role,data,arrived=self.take(wait)
                self.diagnostic_role=role
                demand(self.ms()-arrived<=1000,"STALE_CHILD_EVENT")
                if data is None:
                    p=self.children[role]; status=p.wait(timeout=2);exited[role]=status
                    if role=="claimant":
                        demand(status==-signal.SIGKILL and "claimant_killed" in flags,"CLAIMANT_EXIT")
                    elif role=="worker":
                        demand(healthy and verified==1 and status==0,"WORKER_EXIT")
                        self.record("worker_finished",pid=p.pid,verified=1,exit=status)
                    elif role=="reconnect":
                        demand("stale_reconnect_rejected" in flags and status==0,"RECONNECT_EXIT")
                    else:
                        demand(role+"_disconnected" in flags and status==0,"PEER_EXIT")
                else:
                    name=validate_event(role,data)
                    if role in ("publisher","listener"):
                        if name=="decoded":
                            demand(stage!="reconnect" and "listener_disconnected" not in flags,"LATE_AUDIO")
                            f,n=data["frames"],data["nonzero"]
                            demand(f>prev[0] and prev[1]<=n<=f and n-prev[1]<=f-prev[0],"AUDIO_COUNTER")
                            self.record("decoded",frames=f,nonzero=n)
                            if n>prev[1]:samples.append(self.ms())
                            prev=f,n
                        else:
                            event=role+"_"+name
                            demand(event not in flags,"DUPLICATE")
                            if name=="disconnected":demand(stage=="recovering","EARLY_DISCONNECT")
                            flags.add(event);self.record(event,**({"explicit_removal":data["explicit_removal"]} if name=="disconnected" else {}))
                    elif role=="claimant":
                        demand(stage=="claiming" and data["attempt"]==1 and "claim_acquired" not in flags,"CLAIM_RESULT")
                        p=self.children[role]
                        demand(p.poll() is None and samples and self.ms()-samples[-1]<=3000,"CLAIM_NOT_LIVE")
                        self.record("claim_acquired",attempt=1,pid=p.pid); flags.add("claim_acquired")
                        p.kill();exitcode=p.wait(timeout=2)
                        demand(exitcode==-signal.SIGKILL,"SIGKILL_NOT_PROVEN")
                        self.record("claimant_killed",pid=p.pid,exit=exitcode);flags.add("claimant_killed")
                        # Ensure distinct monotonic events even if fork is rapid.
                        until=self.ms()+1
                        while self.ms()<until:time.sleep(.001)
                        self.diagnostic_stage="recovering"
                        w=self.launch("worker",configs["worker"])
                        self.record("worker_started",pid=w.pid);stage="recovering";stage_time=self.ms()
                    elif role=="worker":
                        demand(stage=="recovering","UNEXPECTED_WORKER")
                        if name=="verified":
                            verified+=1;demand(verified==1,"DUPLICATE_RECOVERY")
                            self.record("worker_verified",pid=self.children[role].pid);flags.add("worker_verified")
                        else:
                            demand(verified==1 and not healthy,"UNVERIFIED_HEALTH")
                            healthy=True
                    elif role=="reconnect":
                        demand(stage=="reconnect" and "stale_reconnect_rejected" not in flags,"UNEXPECTED_RECONNECT")
                        self.record("stale_reconnect_rejected",token_still_valid=data["token_still_valid"],
                            definitive_rejection=data["definitive_rejection"],connected=data["connected"])
                        flags.add("stale_reconnect_rejected")
                if stage=="waiting_audio":
                    if len(samples)>=2 and prev[1]>=50 and self.ms()-samples[-1]<=3000 and {
                            "publisher_connected","publisher_published","listener_connected"}<=flags:
                        self.diagnostic_stage="claiming"
                        self.launch("claimant",configs["claimant"]);stage="claiming";stage_time=self.ms()
                    else:demand(self.ms()-stage_time<=30000,"AUDIO_NOT_READY")
                elif stage in ("claiming","recovering"):
                    if "listener_disconnected" not in flags:
                        demand(samples and self.ms()-samples[-1]<=3000,"AUDIO_GAP")
                    if stage=="claiming":demand(self.ms()-stage_time<=15000,"CLAIM_TIMEOUT")
                    if stage=="recovering" and {"publisher_disconnected","listener_disconnected","worker_verified"}<=flags and {"publisher","listener","worker"}<=set(exited):
                        self.diagnostic_stage="reconnect"
                        self.launch("reconnect",configs["reconnect"]);stage="reconnect"
                elif stage=="reconnect" and "reconnect" in exited:
                    demand("claimant" in exited,"CLAIMANT_EXIT_UNOBSERVED")
                    self.diagnostic_stage="evidence_gate"; self.diagnostic_role=None
                    marker=check_events(self.events,evidence_mode=self.mode)
                    return {"verdict":marker,"events":self.events}
        finally:
            # Never count cleanup as provider-induced disconnection.
            for p in self.children.values():
                if p.poll() is None:
                    try:os.killpg(p.pid,signal.SIGKILL)
                    except ProcessLookupError:pass
                try:p.wait(timeout=2)
                except subprocess.TimeoutExpired:pass
                if p.stdout:p.stdout.close()

def main():
    # No live command dispatch without a separately reviewed worker adapter.
    # Explicitly validate input only for the offline synthetic process fixture.
    if sys.argv[1:]!=["--offline-fixture"]:
        print('LIVE_ADAPTER_NOT_ADMITTED');return 2
    s=Supervisor(lambda role:[sys.executable,"-u",str(ROOT/"fixture_child.py"),role],mode="offline")
    try:
        r=s.run({k:{} for k in SCHEMA});print(json.dumps(r));return 0
    except (TrialRejected,EvidenceRejected):
        print("OFFLINE_FIXTURE_INCOMPLETE");return 1
if __name__=="__main__":sys.exit(main())
