"""Offline validator for room-only, short-lived peer grant envelopes.
The JWT signature is verified by LiveKit, NOT by this local scope check.
No raw token/host/room values are printed or written.
"""
import base64, json, re, time
UUID=r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
ROOM=re.compile(r"church-pair-("+UUID+")-("+UUID+")$")
HOST=re.compile(r"[a-z0-9-]+\.livekit\.cloud$")
TOKEN=re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$")
PEER_TTL_SECONDS=480
PEER_FIELDS={"host","room","role","identity","publisher","token","seconds"}
TOP_FIELDS={"iss","sub","identity","iat","nbf","exp","jti","video","name","metadata","attributes"}
VIDEO_FIELDS={"room","roomJoin","canPublish","canSubscribe","canPublishData","canPublishSources",
              "roomCreate","roomList","roomAdmin","roomRecord","ingressAdmin","hidden","recorder","agent"}
def reject():
    raise ValueError("peer scope rejected")
def validate(cfg, *, expected_host, expected_room, now=None):
    # expected_host and room come from the separately approved private trial envelope.
    # Do not rely on self-asserted config to establish isolation.
    if type(cfg) is not dict or set(cfg)!=PEER_FIELDS: reject()
    if not isinstance(expected_host,str) or not HOST.fullmatch(expected_host) or cfg["host"]!=expected_host: reject()
    if not isinstance(expected_room,str) or not ROOM.fullmatch(expected_room) or cfg["room"]!=expected_room: reject()
    m=ROOM.fullmatch(expected_room)
    if cfg["publisher"]!="church-pair-feed-"+m.group(2) or cfg["role"] not in ("publisher","listener"): reject()
    if type(cfg["seconds"]) is not int or not 1<=cfg["seconds"]<=180: reject()
    if not isinstance(cfg["token"],str) or len(cfg["token"])>8192 or not TOKEN.fullmatch(cfg["token"]): reject()
    try:
        payload=cfg["token"].split(".")[1]
        c=json.loads(base64.urlsafe_b64decode(payload+"="*(-len(payload)%4)))
    except Exception: reject()
    if type(c) is not dict or not set(c)<=TOP_FIELDS or c.get("sub")!=cfg["identity"]: reject()
    if "identity" in c and (type(c["identity"]) is not str or c["identity"]!=c["sub"]): reject()
    if any(c.get(k) not in (None,"",{}) for k in ("metadata","attributes","name")): reject()
    now=time.time() if now is None else now
    exp=c.get("exp"); nbf=c.get("nbf"); issued=c.get("iat",nbf)
    # Provider revocation is measured against nbf. Require an explicit nbf
    # and cap both possible issuance clocks, with headroom under 10 minutes.
    if any(type(t) is not int for t in (exp,nbf,issued)): reject()
    if nbf>now+3 or issued>now+3 or not 0<exp-nbf<=PEER_TTL_SECONDS or not 0<exp-issued<=PEER_TTL_SECONDS:reject()
    if not now+cfg["seconds"]+45<=exp<=now+PEER_TTL_SECONDS:reject()
    v=c.get("video")
    if type(v) is not dict or not set(v)<=VIDEO_FIELDS or v.get("room")!=expected_room or v.get("roomJoin") is not True: reject()
    if any(v.get(k,False) is not False for k in ("roomCreate","roomList","roomAdmin","roomRecord","ingressAdmin","hidden","recorder","agent","canPublishData")): reject()
    if v.get("canPublishData") is not False: reject()
    if cfg["role"]=="publisher":
        if cfg["identity"]!=cfg["publisher"] or v.get("canPublish") is not True or v.get("canSubscribe") is not False or v.get("canPublishSources")!=["microphone"]: reject()
    else:
        if not isinstance(cfg["identity"],str) or not re.fullmatch("listener-"+UUID,cfg["identity"]) or v.get("canSubscribe") is not True or v.get("canPublish") is not False or v.get("canPublishSources") not in (None,[]): reject()
    return "PEER_SCOPE_PRECHECK_PASS"
