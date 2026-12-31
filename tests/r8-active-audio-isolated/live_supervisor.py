"""Public-safe one-shot CLI candidate, separate from private control-plane SQL.
The single environment envelope is consumed once; only each role's own scoped
configuration is transmitted over stdin. No output except normalized evidence.
"""
import base64,json,os,re,sys,time,uuid,shutil,subprocess
from pathlib import Path
from urllib.parse import urlsplit
from supervisor import Supervisor,TrialRejected,child_environment
from evidence_gate import EvidenceRejected,EVENTS,INTS
from failure_diagnostic import summary,WORKER_CODES
from peer_scope import validate,HOST,ROOM,TOKEN
from live_child import control_config

ROOT=Path(__file__).resolve().parent
def require(x):
    if not x:raise ValueError("RUNNER_ADMISSION_DENIED")
def parse_payload(token):
    p=token.split(".")[1];return json.loads(base64.urlsafe_b64decode(p+"="*(-len(p)%4)))
def admit(env):
    require(type(env) is dict and set(env)=={"expected_host","expected_room","expected_db","publisher","listener","control"})
    h,r,d=env["expected_host"],env["expected_room"],env["expected_db"]
    require(type(h) is str and HOST.fullmatch(h) and type(r) is str and ROOM.fullmatch(r))
    require(type(d) is str and re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co",d))
    p,l,c=env["publisher"],env["listener"],env["control"]
    validate(p,expected_host=h,expected_room=r);validate(l,expected_host=h,expected_room=r)
    require(p["role"]=="publisher" and l["role"]=="listener" and p["seconds"]==l["seconds"]==175
            and p["identity"]!=l["identity"] and p["publisher"]==l["publisher"])
    control_config(c)
    require(c["room"]==r and c["db"]==d and c["deadline"]>=int(time.time()*1000)+240000)
    # The legacy gateway JWT is public anon only, not service_role or user auth.
    anon=parse_payload(c["anon"])
    require(anon.get("role")=="anon" and anon.get("ref")==urlsplit(d).hostname.split(".")[0])
    require(type(anon.get("exp")) is int and anon["exp"]>time.time()+240)
    pp=lambda x:{"peer":x,"expected_host":h,"expected_room":r}
    return {"publisher":pp(p),"listener":pp(l),"claimant":c,"worker":c,"reconnect":pp(l)}
def resolve_node():
    # Resolve the already selected runner executable once before stripping its
    # PATH; verify that it runs under exactly the child environment.
    found=shutil.which("node")
    require(found is not None)
    resolved=Path(found).resolve(strict=True)
    require(resolved.is_file() and os.access(resolved,os.X_OK))
    subprocess.run([str(resolved),"--version"],env=child_environment(),
        stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,check=True)
    return str(resolved)
def command(role,node_path):
    if role=="reconnect":
        require(Path(node_path).is_absolute())
        return [node_path,str(ROOT/"reconnect-browser.mjs")]
    return [sys.executable,"-u",str(ROOT/"live_child.py"),role]

# Explicit allowlists: never echo a raw exception, stack trace, child output,
# URL, token, room, PID, or user-controlled text. A failure remains a failure.
PHASES={"runner_admission","launching_peers","waiting_audio","claiming","recovering","reconnect","event_gate"}
SAFE_REASON={"CHILD_LAUNCH","CHILD_MESSAGE","CHILD_SCHEMA","CHILD_FIELD","CHILD_ABORT","CHILD_INPUT",
 "CLAIMANT_EXIT","CLAIMANT_EXIT_UNOBSERVED","CLAIM_NOT_LIVE","CLAIM_RESULT","CLAIM_TIMEOUT","CLAIMANT_NOT_KILLED",
 "AUDIO_COUNTER","AUDIO_GAP","AUDIO_NOT_PROVEN_BEFORE_CLAIM","AUDIO_NOT_PROVEN_THROUGH_LOSS","AUDIO_NOT_READY",
 "CUTOFF_NOT_CORRELATED","CUTOFF_NOT_DURING_RECOVERY","DECODE_TIMESTAMPS","DUPLICATE","DUPLICATE_EVENT","DUPLICATE_RECOVERY",
 "EARLY_DISCONNECT","EVENT_COUNT","EVENT_SCHEMA","EVENT_TIMEOUT","FIELD_TYPE","FRAME_COUNTER","LATE_AUDIO","MEDIA_DEADLINE",
 "MISSING_CONFIG","MISSING_EVENT","EXPLICIT_REMOVAL_UNPROVEN","MODE","NOT_INDEPENDENT","PEERS_NOT_READY","PEER_EXIT","RECONNECT_EXIT","REPEAT_CHILD",
 "SIGKILL_NOT_PROVEN","STALE_CHILD_EVENT","STALE_RECONNECT_UNPROVEN","STALE_TOKEN_RECONNECTED","TAKEOVER_ORDER","TIME_ORDER_OR_BUDGET",
 "UNEXPECTED_RECONNECT","UNEXPECTED_WORKER","UNKNOWN_EVENT","UNVERIFIED_HEALTH","WORKER_EXIT","WORKER_NOT_VERIFIED","ABORT_OR_LOCAL_STOP"}
def safe_ledger(events):
    # Only known names/fields and bounded numerical or Boolean data. Replace
    # OS process IDs by local sequential tags, preserving distinctness.
    if type(events) is not list or len(events)>2000:return []
    out=[];pids={};last=-1
    for e in events:
        if type(e) is not dict or type(e.get("event")) is not str or e["event"] not in EVENTS:return []
        fields=EVENTS[e["event"]]
        if set(e)!={"event","ms",*fields} or type(e["ms"]) is not int or not last<=e["ms"]<=180000:return []
        last=e["ms"];v={"event":e["event"],"ms":last}
        for k in fields:
            x=e[k]
            if type(x) is not (int if k in INTS else bool):return []
            if k=="pid":
                if x<=0:return []
                if x not in pids:pids[x]=len(pids)+1
                x=pids[x]
            v[k]=x
        out.append(v)
    return out

def incomplete(exc,supervisor,stage="runner_authority"):
    d=getattr(supervisor,"diagnostic_stage",stage)
    phase=getattr(supervisor,"phase",None) if supervisor is not None else "runner_admission"
    if phase is None:phase={"evidence_gate":"event_gate","supervisor_setup":"launching_peers"}.get(d,d)

    reason="OTHER_FAILURE"
    if isinstance(exc,(TrialRejected,EvidenceRejected)) and len(exc.args)==1 and type(exc.args[0]) is str and exc.args[0] in SAFE_REASON|WORKER_CODES:
        reason=exc.args[0]
    events=supervisor.events if supervisor is not None else []
    names={event["event"] for event in events}
    stale=next((e for e in events if e.get("event")=="stale_reconnect_rejected"),{})
    diagnostic=summary(exc,trial_type=TrialRejected,stage=d,role=getattr(supervisor,"diagnostic_role",None),observed=events)
    return {**diagnostic,"phase":phase if phase in PHASES else "unknown",
            "reason":reason,"claim_observed":"claim_acquired" in names,
            "claimant_killed_observed":"claimant_killed" in names,
            "worker_started_observed":"worker_started" in names,"worker_verified_observed":"worker_verified" in names,
            "worker_finished_observed":"worker_finished" in names,
            "publisher_disconnected_observed":"publisher_disconnected" in names,
            "listener_disconnected_observed":"listener_disconnected" in names,
            "reconnect_observed":"stale_reconnect_rejected" in names,
            "reconnect_connected":stale.get("connected") is True,
            "reconnect_authorization_denied":stale.get("definitive_rejection") is True,
            "reconnect_original_token_still_valid":stale.get("token_still_valid") is True,
            "normalized_failure_ledger":safe_ledger(events)}
def runner_authority(e):
    require(e.get("GITHUB_REPOSITORY")=="rodriguezdiego326-max/the-way-app")
    require(e.get("GITHUB_REF")=="refs/heads/codex/r8-active-audio-20261231")
    require(e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_EVENT_NAME")=="push")
    require(e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64")
    require(not any(e.get(k,"").lower() in ("1","true","yes") for k in ("RUNNER_DEBUG","ACTIONS_STEP_DEBUG","ACTIONS_RUNNER_DEBUG")))
def main():
    raw=os.environ.pop("R8_EPHEMERAL_ENVELOPE",""); supervisor=None;stage="runner_authority"
    try:
        runner_authority(os.environ)
        stage="node_preflight";node_path=resolve_node()
        stage="envelope";require(0<len(raw)<=32768)
        stage="admission";conf=admit(json.loads(raw));raw=""
        stage="dependency"
        require(Path("/tmp/chromium").is_file() and os.access("/tmp/chromium",os.X_OK))
        stage="supervisor_setup";supervisor=Supervisor(lambda role:command(role,node_path),mode="hosted")
        r=supervisor.run(conf)
        r["events"]=safe_ledger(r["events"])
        require(bool(r["events"]))
        print(json.dumps(r,separators=(",",":")))
        return 0
    except (TrialRejected,EvidenceRejected,ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError) as exc:
        print(json.dumps(incomplete(exc,supervisor,stage=stage),separators=(",",":")));return 1
    except BaseException as exc:
        print(json.dumps(incomplete(exc,supervisor,stage=stage),separators=(",",":")));return 2
if __name__=="__main__":sys.exit(main())
