"""Unadmitted live adapter candidate. Requires reviewed SDK + rollback-tested
control-plane route before a public runner can use it. Never logs raw errors."""
import array, asyncio, base64, hashlib, hmac, http.client, json, math, re, sys, time, uuid
from peer_scope import validate, HOST, ROOM, TOKEN
from urllib.parse import urlsplit
from failure_diagnostic import WORKER_CODES

# Process-local and fixed, never sourced from JSON, provider text or secrets.
worker_phase="WORKER_SCOPE"

def emit(name,**fields):print(json.dumps(dict(event=name,**fields),separators=(",",":")),flush=True)
def require(ok):
    if not ok:raise ValueError("scope")
def nowms():return int(time.time()*1000)
def sign(secret,msg):return hmac.new(bytes.fromhex(secret),"\n".join(msg).encode(),hashlib.sha256).hexdigest()
def control_config(cfg):
    require(type(cfg) is dict and set(cfg)=={"db","room","window","secret","anon","deadline"})
    require(type(cfg["db"]) is str and re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co",cfg["db"]))
    require(type(cfg["room"]) is str and ROOM.fullmatch(cfg["room"]))
    require(re.fullmatch(r"[0-9a-f]{64}",cfg["secret"]) and TOKEN.fullmatch(cfg["anon"]))
    require(str(uuid.UUID(cfg["window"],version=4))==cfg["window"])
    require(type(cfg["deadline"]) is int and nowms()+60000<cfg["deadline"]<=nowms()+900000)
def call(cfg,op):
    require(nowms()+45000<cfg["deadline"])
    issue,nonce=str(nowms()),str(uuid.uuid4())
    if op=="claim":
        route="/functions/v1/test11-r8-active-claim"
        hdr={"x-fault-window":cfg["window"],"x-fault-nonce":nonce,"x-fault-time":issue,
             "x-fault-signature":sign(cfg["secret"],["solapath-r8-active-claim-v1",cfg["db"]+route,"POST",cfg["window"],cfg["room"],issue,nonce])}
    else:
        require(op in ("health","run"));route="/functions/v1/test11-r8-recovery"
        hdr={"X-Recovery-Window":cfg["window"],"X-Recovery-Nonce":nonce,"X-Recovery-Issued":issue,
             "X-Recovery-Operation":op,"X-Recovery-Signature":sign(cfg["secret"],["solapath-r8-recovery-v1",cfg["db"]+route,"POST",cfg["window"],nonce,issue,op])}
    hdr.update({"Authorization":"Bearer "+cfg["anon"],"apikey":cfg["anon"],"Content-Length":"0"})
    # No redirects, proxy credentials, raw logs, responses or retry on transport error.
    c=http.client.HTTPSConnection(urlsplit(cfg["db"]).hostname,timeout=15 if op=="claim" else 40)
    try:
        c.request("POST",route,body=b"",headers=hdr)
        r=c.getresponse();body=r.read(513)
        require(len(body)<=512)
        return r.status,json.loads(body)
    finally:c.close()

def claim(cfg):
    control_config(cfg);status,result=call(cfg,"claim")
    require(status==200 and result=={"outcome":"claimed","attempt":1})
    emit("claimed",attempt=1)
    # Withhold provider action and completion. Only the independent supervisor
    # may SIGKILL this process. No job ID, lease or service credential is returned.
    time.sleep(180)
    raise RuntimeError("not killed")
def worker(cfg):
    global worker_phase
    worker_phase="WORKER_SCOPE";control_config(cfg)
    def health(*,final=False):
        global worker_phase
        worker_phase="WORKER_FINAL_HEALTH_REQUEST" if final else "WORKER_PRE_HEALTH_REQUEST"
        code,r=call(cfg,"health")
        worker_phase="WORKER_FINAL_HEALTH_RESPONSE" if final else "WORKER_PRE_HEALTH_RESPONSE"
        require(code==200 and type(r) is dict and set(r)=={"outcome","counts"} and r["outcome"]=="configured")
        v=r["counts"];require(type(v) is dict and set(v)=={"pending","expired","overdue","retries"}
                             and all(type(x) is int and x>=0 for x in v.values()))
        return v
    # Wait AFTER each response, never send-to-send. Only one success is allowed.
    # No retry on ambiguous outcome; idle polls are legitimate before lease expiry.
    for _ in range(40):
        h=health()
        worker_phase="WORKER_PRE_HEALTH_COUNTS"
        require(h["pending"]==1 and h["retries"]==0)
        time.sleep(2)
        worker_phase="WORKER_RUN_REQUEST";code,r=call(cfg,"run")
        worker_phase="WORKER_RUN_RESPONSE";require(code==200 and r in ({"outcome":"idle"},{"outcome":"verified"}))
        if r["outcome"]=="verified":
            worker_phase="WORKER_VERIFIED_EVENT";emit("verified");time.sleep(2)
            final=health(final=True)
            worker_phase="WORKER_FINAL_HEALTH_NONZERO"
            require(all(v==0 for v in final.values()))
            worker_phase="WORKER_HEALTHY_EVENT";emit("healthy");return
        time.sleep(2)
    worker_phase="WORKER_BUDGET";raise RuntimeError("worker budget")
def token_exp(token):
    p=token.split(".")[1];return json.loads(base64.urlsafe_b64decode(p+"="*(-len(p)%4)))["exp"]

async def rtc_peer(cfg,role):
    from livekit import rtc
    peer=cfg["peer"];validate(peer,expected_host=cfg["expected_host"],expected_room=cfg["expected_room"])
    require(peer["role"]==("listener" if role=="reconnect" else role))
    room=rtc.Room(); done=asyncio.Event(); counts={"frames":0,"nonzero":0}; tasks=set()
    source=None; local_stop=False; remote_reason=False; unexpected=False; subscribed_once=False
    @room.on("disconnected")
    def disconnected(reason):
        nonlocal remote_reason
        remote_reason=(not local_stop and reason==rtc.DisconnectReason.PARTICIPANT_REMOVED)
        done.set()
    @room.on("track_subscribed")
    def subscribed(track,pub,remote):
        nonlocal unexpected,subscribed_once
        if (role!="listener" or subscribed_once or remote.identity!=peer["publisher"] or track.kind!=rtc.TrackKind.KIND_AUDIO
           or pub.source!=rtc.TrackSource.SOURCE_MICROPHONE):
            unexpected=True;done.set();return
        subscribed_once=True
        async def consume():
            stream=rtc.AudioStream(track,sample_rate=48000,num_channels=1,capacity=50)
            try:
                async for event in stream:
                    if done.is_set():break
                    counts["frames"]+=1
                    if any(abs(x)>100 for x in event.frame.data):counts["nonzero"]+=1
                    if counts["frames"]%25==0:emit("decoded",**counts)
            finally:await stream.aclose()
        t=asyncio.create_task(consume());tasks.add(t)
        def finished(task):
            tasks.discard(task)
            if not task.cancelled() and task.exception() is not None:done.set()
        t.add_done_callback(finished)
    @room.on("reconnecting")
    def reconnecting():done.set()
    try:
        options=rtc.RoomOptions(auto_subscribe=role=="listener",connect_timeout=14)
        if role=="reconnect":
            # Python SDK ConnectError exposes a message, not a typed rejection
            # code. Never classify a generic ConnectError, DNS or timeout as
            # proof of refusal. A definitive service response adapter is still
            # required before live admission.
            still_valid=token_exp(peer["token"])>time.time()+10
            try:await asyncio.wait_for(room.connect("wss://"+peer["host"],peer["token"],options),18)
            except Exception:
                emit("rejected",token_still_valid=still_valid and token_exp(peer["token"])>time.time(),
                     definitive_rejection=False,connected=False)
                return
            emit("rejected",token_still_valid=still_valid,definitive_rejection=False,connected=True);return
        await asyncio.wait_for(room.connect("wss://"+peer["host"],peer["token"],options),18)
        emit("connected")
        if role=="publisher":
            source=rtc.AudioSource(48000,1,queue_size_ms=200)
            track=rtc.LocalAudioTrack.create_audio_track("synthetic-tone",source)
            await room.local_participant.publish_track(track,rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
            emit("published")
            start=time.monotonic();index=0
            while not done.is_set() and time.monotonic()-start<peer["seconds"]:
                f=array.array("h",(int(1900*math.sin(2*math.pi*997*(index+i)/48000)) for i in range(960)))
                await source.capture_frame(rtc.AudioFrame(f.tobytes(),48000,1,960))
                index+=960
                await asyncio.sleep(max(0,start+index/48000-time.monotonic()))
        else:
            try:await asyncio.wait_for(done.wait(),peer["seconds"])
            except asyncio.TimeoutError:pass
        if unexpected:emit("unexpected_track");raise ValueError("unexpected")
        if not remote_reason:emit("deadline");raise ValueError("cutoff unproven")
        emit("disconnected",explicit_removal=True)
    finally:
        local_stop=True
        for t in list(tasks):t.cancel()
        if tasks:await asyncio.gather(*list(tasks),return_exceptions=True)
        if source:await source.aclose()
        try:await asyncio.wait_for(room.disconnect(),4)
        except Exception:pass

if __name__=="__main__":
    role=None
    try:
        if len(sys.argv)!=2:raise ValueError()
        role=sys.argv[1];cfg=json.loads(sys.stdin.readline(32769))
        if role=="worker":worker(cfg)
        elif role=="claimant":claim(cfg)
        elif role in ("publisher","listener","reconnect"):asyncio.run(rtc_peer(cfg,role))
        else:raise ValueError()
    except BaseException:
        if role=="worker" and worker_phase in WORKER_CODES:
            emit("error",reason=worker_phase)
        else:emit("error")
        sys.exit(2)
