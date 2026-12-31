"""Public-safe one-shot CLI candidate, separate from private control-plane SQL.
The single environment envelope is consumed once; only each role's own scoped
configuration is transmitted over stdin. No output except normalized evidence.
"""
import base64,json,os,re,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from supervisor import Supervisor,TrialRejected
from evidence_gate import EvidenceRejected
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
def command(role):
    if role=="reconnect":return ["node",str(ROOT/"reconnect-browser.mjs")]
    return [sys.executable,"-u",str(ROOT/"live_child.py"),role]
def runner_authority(e):
    require(e.get("GITHUB_REPOSITORY")=="rodriguezdiego326-max/the-way-app")
    require(e.get("GITHUB_REF")=="refs/heads/codex/r8-active-audio-20261231")
    require(e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_EVENT_NAME")=="push")
    require(e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64")
    require(not any(e.get(k,"").lower() in ("1","true","yes") for k in ("RUNNER_DEBUG","ACTIONS_STEP_DEBUG","ACTIONS_RUNNER_DEBUG")))
def main():
    raw=os.environ.pop("R8_EPHEMERAL_ENVELOPE","")
    try:
        runner_authority(os.environ)
        require(0<len(raw)<=32768)
        conf=admit(json.loads(raw));raw=""
        require(Path("/tmp/chromium").is_file() and os.access("/tmp/chromium",os.X_OK))
        r=Supervisor(command,mode="hosted").run(conf)
        print(json.dumps(r,separators=(",",":")))
        return 0
    except (TrialRejected,EvidenceRejected,ValueError,TypeError,KeyError,OSError):
        print("HOSTED_TRIAL_INCOMPLETE_NO_PASS");return 1
    except BaseException:
        print("HOSTED_TRIAL_INCOMPLETE_NO_PASS");return 2
if __name__=="__main__":sys.exit(main())
