"""Optional, staging-only control plane, exposed ONLY through trusted HTTPS proxy.
No service-role key or LiveKit credentials in the app. Existing server endpoint
checks the user JWT and verified leadership. Only operator-staged churches enroll.
"""
import json
import os
import re
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import gateway as gw

SUPABASE = os.environ.get("GATEWAY_SUPABASE_URL", "")
ANON = os.environ.get("GATEWAY_SUPABASE_ANON_KEY", "")
PUBLIC_HOST = os.environ.get("GATEWAY_PUBLIC_HOST", "")
PUBLIC_PORT = os.environ.get("GATEWAY_PUBLIC_PORT", "1936")
ORIGINS = frozenset(x.strip() for x in os.environ.get("GATEWAY_APP_ORIGINS", "").split(",") if x.strip())
SLOTS = threading.BoundedSemaphore(8)
JWT = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\Z")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def check_config():
    parsed = urlsplit(SUPABASE)
    if (parsed.scheme != "https" or not parsed.hostname or not re.fullmatch(r"[a-z0-9]+\.supabase\.co", parsed.hostname)
        or parsed.netloc != parsed.hostname or parsed.path not in ("", "/") or parsed.query or parsed.fragment or not ANON):
        raise ValueError("invalid_auth_service")
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", PUBLIC_HOST) or not ORIGINS:
        raise ValueError("invalid_public_host")
    if not re.fullmatch(r"[1-9][0-9]{0,4}", PUBLIC_PORT) or int(PUBLIC_PORT)>65535:
        raise ValueError("invalid_public_port")

def authorize_leader(token, church):
    # No token forwarding to caller-chosen URLs and no redirects.
    if not isinstance(token, str) or len(token) > 8192 or not JWT.fullmatch(token):
        return False
    request = urllib.request.Request(SUPABASE.rstrip("/") + "/functions/v1/church-live-feed-admin",
        data=json.dumps({"action":"status", "churchId":church}).encode(),
        headers={"Authorization":"Bearer "+token, "apikey":ANON, "Content-Type":"application/json"}, method="POST")
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=8) as response:
            body = json.loads(response.read(16385))
        return isinstance(body, dict) and body.get("canManageLiveFeed") is True and isinstance(body.get("settings"), dict) and body["settings"].get("enabled") is True and body["settings"].get("input_type") == "rtmp"
    except Exception:
        return False

def public_status(registry, church):
    entry = registry.get(church)
    if not isinstance(entry, dict):
        return {"state":"not_staged"}
    # Does not mean audio is flowing; existing feed_health handles that.
    if entry.get("enabled") is True and gw.DIGEST_RE.fullmatch(str(entry.get("key_digest",""))):
        return {"state":"registered", "serverUrl":"rtmps://"+PUBLIC_HOST+":"+PUBLIC_PORT+"/live/"+church}
    if entry.get("enabled") is False and "key_digest" not in entry:
        return {"state":"staged"}
    return {"state":"unavailable"}

def handle(body, token, authorize=authorize_leader, read=None, update=None, pepper=None):
    try:
        if not isinstance(body, dict):
            return 400, {"error":"invalid_request"}
        church = gw.church_id(body.get("churchId"))
        action = body.get("action")
        if action not in ("status","register") or set(body) - ({"churchId","action"} if action == "status" else {"churchId","action","key","dedicated"}):
            return 400, {"error":"invalid_request"}
        if not authorize(token,church):
            return 403, {"error":"leadership_or_rtmp_feed_required"}
        read = read or (lambda:json.loads(gw.read_private(gw.CONFIG)))
        update = update or gw.update_registry
        if action == "status":
            return 200, public_status(read(),church)
        if body.get("dedicated") is not True:
            return 400, {"error":"dedicated_key_required"}
        key = body.get("key")
        if not isinstance(key,str) or not gw.KEY_RE.fullmatch(key):
            return 400, {"error":"invalid_key"}
        digest = gw.key_digest(pepper if pepper is not None else gw.read_private(gw.PEPPER),church,key)
        def register(registry):
            entry = registry.get(church)
            if not isinstance(entry,dict):
                raise ValueError("not_staged")
            if entry.get("enabled") is True:
                # Retry of same key is idempotent, never overwrite.
                import hmac
                if hmac.compare_digest(str(entry.get("key_digest","")),digest):
                    return public_status(registry,church)
                raise ValueError("already_registered")
            if entry.get("enabled") is not False or "key_digest" in entry:
                raise ValueError("not_staged")
            gw.target_url(entry.get("target"),gw.TARGET_HOST,gw.TEST_MODE)
            registry[church] = {**entry,"enabled":True,"key_digest":digest}
            return public_status(registry,church)
        try:
            return 200, update(register)
        except ValueError as exc:
            code = str(exc)
            return 409, {"error":code if code in ("not_staged","already_registered") else "registration_unavailable"}
    except Exception:
        return 400, {"error":"registration_unavailable"}

class ControlHandler(BaseHTTPRequestHandler):
    def log_message(self,*_):
        pass
    def reply(self,status,body):
        encoded = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(encoded)))
        self.send_header("Cache-Control","no-store")
        self.send_header("Vary","Origin")
        if self.headers.get("Origin") in ORIGINS:
            self.send_header("Access-Control-Allow-Origin",self.headers["Origin"])
        self.end_headers()
        self.wfile.write(encoded)
    def do_OPTIONS(self):
        if self.path != "/v1/encoder" or self.headers.get("Origin") not in ORIGINS:
            self.reply(403,{"error":"not_allowed"})
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin",self.headers["Origin"])
        self.send_header("Access-Control-Allow-Methods","POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers","Authorization, Content-Type")
        self.send_header("Vary","Origin")
        self.end_headers()
    def do_POST(self):
        if self.path != "/v1/encoder" or (self.headers.get("Origin") is not None and self.headers.get("Origin") not in ORIGINS):
            self.reply(403,{"error":"not_allowed"})
            return
        if not SLOTS.acquire(blocking=False):
            self.reply(503,{"error":"busy"})
            return
        try:
            length = int(self.headers.get("Content-Length","0"))
            if not 0 < length <= 4096 or self.headers.get("Content-Type","").split(";")[0]!="application/json":
                self.reply(400,{"error":"invalid_request"})
                return
            self.connection.settimeout(5)
            authorization = self.headers.get("Authorization","")
            if not authorization.startswith("Bearer "):
                self.reply(401,{"error":"sign_in_required"})
                return
            status, body = handle(json.loads(self.rfile.read(length)),authorization[7:])
            self.reply(status,body)
        except Exception:
            try:
                self.reply(400,{"error":"invalid_request"})
            except Exception:
                pass
        finally:
            SLOTS.release()

def start_control():
    check_config()
    server = ThreadingHTTPServer(("127.0.0.1",9092),ControlHandler)
    server.daemon_threads=True
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return server
