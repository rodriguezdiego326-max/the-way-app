"""Private, empty-registry TLS startup check. Never enroll churches or accept public media."""
import json
import os
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

def private_write(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(data)

def smoke(cert, child):
    context = ssl.create_default_context(cafile=str(cert))
    for _ in range(40):
        if child.poll() is not None:
            raise RuntimeError("receiver_exited")
        try:
            with socket.create_connection(("127.0.0.1", 1936), timeout=1) as conn:
                with context.wrap_socket(conn, server_hostname="localhost") as tls:
                    if tls.version() not in ("TLSv1.2", "TLSv1.3"):
                        raise RuntimeError("tls_version")
            break
        except OSError:
            time.sleep(.25)
    else:
        raise RuntimeError("receiver_tls_unavailable")
    request = urllib.request.Request("http://127.0.0.1:9091/auth", method="POST",
        headers={"Content-Type": "application/json"},
        data=json.dumps({"action":"publish","protocol":"rtmp","path":"live/11111111-1111-4111-8111-111111111111/fixture-never-registered-123456"}).encode())
    try:
        with urllib.request.urlopen(request, timeout=3):
            raise RuntimeError("empty_registry_authorized")
    except urllib.error.HTTPError as exc:
        if exc.code != 403:
            raise
    print("PASS: private RTMPS receiver TLS handshake; empty registry denies publication", flush=True)

def main():
    with tempfile.TemporaryDirectory(prefix="gateway-private-") as root:
        root = Path(root)
        cert, key = root / "server.crt", root / "server.key"
        subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
            "-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost",
            "-keyout",str(key),"-out",str(cert)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        os.chmod(key,0o600)
        private_write(root/"registry.json", b"{}")
        private_write(root/"pepper", os.urandom(32))
        config = (Path("/app")/"mediamtx.yml").read_text()
        config = config.replace("rtmpsAddress: :1936", "rtmpsAddress: 127.0.0.1:1936")
        config = config.replace("/run/gateway/tls/server.key",str(key)).replace("/run/gateway/tls/server.crt",str(cert))
        if "rtmpsAddress: 127.0.0.1:1936" not in config:
            raise RuntimeError("private_binding_missing")
        private_write(root/"media.yml",config.encode())
        env = {**os.environ, "GATEWAY_REGISTRY":str(root/"registry.json"), "GATEWAY_PEPPER":str(root/"pepper"),
               "GATEWAY_LOCAL_TEST":"0", "GATEWAY_ENABLE_CONTROL":"0", "GATEWAY_LIVEKIT_HOST":""}
        child = subprocess.Popen([sys.executable,"/app/gateway.py","serve","--config",str(root/"media.yml")],env=env)
        def stop(*_):
            raise SystemExit(0)
        signal.signal(signal.SIGTERM,stop)
        signal.signal(signal.SIGINT,stop)
        try:
            smoke(cert,child)
            class Health(BaseHTTPRequestHandler):
                def log_message(self,*_): pass
                def do_GET(self):
                    healthy = self.path=="/health" and child.poll() is None
                    body = b'{"state":"private_staging","registration":false,"public_media":false}' if healthy else b'{"state":"unavailable"}'
                    self.send_response(200 if healthy else 503)
                    self.send_header("Cache-Control","no-store")
                    self.send_header("Content-Type","application/json")
                    self.send_header("Content-Length",str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
            with ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),Health) as server:
                server.timeout=1
                while child.poll() is None:
                    server.handle_request()
            raise RuntimeError("receiver_exited")
        finally:
            if child.poll() is None:
                child.terminate()
                try: child.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()

if __name__=="__main__":
    try: main()
    except Exception:
        print("Private staging startup failed",file=sys.stderr)
        sys.exit(1)
