"""No network or media. Independent deterministic process timing fixture only."""
import json,sys,time
role=sys.argv[1]; cfg=json.loads(sys.stdin.readline())
def emit(event,**kw):print(json.dumps(dict(event=event,**kw)),flush=True)
def wait(seconds):time.sleep(seconds)
if role=="publisher":
    emit("connected");emit("published");wait(4.1);emit("disconnected",explicit_removal=True)
elif role=="listener":
    emit("connected")
    for n in range(1,9):
        wait(.45);emit("decoded",frames=n*25,nonzero=n*25)
    wait(.5);emit("disconnected",explicit_removal=True)
elif role=="claimant":
    emit("claimed",attempt=1);wait(90)
elif role=="worker":
    wait(2.9);emit("verified");wait(.4);emit("healthy")
elif role=="reconnect":
    emit("rejected",token_still_valid=True,definitive_rejection=True,connected=False)
else:sys.exit(2)
