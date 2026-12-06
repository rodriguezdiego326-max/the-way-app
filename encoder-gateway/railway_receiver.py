"""Fail-closed Railway single-church receiver candidate.

Never use for broad rollout without independent review, trusted certificate,
approved isolated church and end-to-end verification. No generated test certificate
or fixture route is accepted. Secrets are never printed.
"""
import base64
import json
import os
import re
import signal
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from railway_staging import persistent_gateway_root,drop_privileges,private_write

CA_FILE="/etc/ssl/certs/ca-certificates.crt"

def env_secret(name,limit):
    raw=os.environ.pop(name,"")
    if not raw or len(raw)>limit*2:
        raise ValueError("required_secret_missing")
    data=base64.b64decode(raw,validate=True)
    if not data or len(data)>limit:
        raise ValueError("invalid_secret")
    return data

def checked_files(cert,key,host,root):
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+",host):
        raise ValueError("invalid_public_hostname")
    certfile,keyfile=root/"server.crt",root/"server.key"
    blocks=re.findall(rb"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----",cert,re.S)
    if not blocks or len(blocks)>8:
        raise ValueError("invalid_certificate_chain")
    private_write(certfile,cert)
    private_write(keyfile,key)
    leaf=root/"leaf.pem"
    private_write(leaf,blocks[0]+b"\n")
    argv=["openssl","verify","-purpose","sslserver","-verify_hostname",host,"-CAfile",CA_FILE]
    if len(blocks)>1:
        intermediate=root/"intermediate.pem"
        private_write(intermediate,b"\n".join(blocks[1:])+b"\n")
        argv+=["-untrusted",str(intermediate)]
    subprocess.run(argv+[str(leaf)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10)
    subprocess.run(["openssl","x509","-in",str(leaf),"-checkend","86400","-noout"],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10)
    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile,keyfile)
    return certfile,keyfile

def initialize_route(root,church,bootstrap,gw):
    registry,pepper=root/"registry.json",root/"pepper"
    if registry.exists()!=pepper.exists():
        raise ValueError("partial_live_registry")
    if not registry.exists():
        # Only a single explicitly approved church can be initialized. An operator
        # stages the private upstream target once, never automatically overwrites it.
        target=gw.target_url(bootstrap,gw.TARGET_HOST,False)
        private_write(registry,json.dumps({church:{"target":target,"enabled":False}}).encode())
        private_write(pepper,os.urandom(32))
    for f in (registry,pepper):
        info=f.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
            raise ValueError("unsafe_live_registry")
    values=json.loads(registry.read_text())
    if set(values)!={church} or len(pepper.read_bytes())<32:
        raise ValueError("unexpected_live_registry")
    entry=values[church]
    target=gw.target_url(entry.get("target"),gw.TARGET_HOST,False)
    if bootstrap and bootstrap!=target:
        raise ValueError("live_target_change_requires_review")
    if entry.get("enabled") is True:
        if not gw.DIGEST_RE.fullmatch(str(entry.get("key_digest",""))):
            raise ValueError("invalid_live_registry")
    elif entry.get("enabled") is not False or "key_digest" in entry:
        raise ValueError("invalid_live_registry")
    return registry,pepper

def verify_local_media(child,host):
    context=ssl.create_default_context()
    for _ in range(60):
        if child.poll() is not None:
            raise RuntimeError("receiver_exited")
        try:
            with socket.create_connection(("127.0.0.1",1936),timeout=1) as sock:
                with context.wrap_socket(sock,server_hostname=host) as tls:
                    if tls.version() not in ("TLSv1.2","TLSv1.3"):
                        raise RuntimeError("unsupported_tls")
            return
        except OSError:
            time.sleep(.25)
    raise RuntimeError("verified_receiver_unavailable")

def main():
    if os.environ.get("GATEWAY_RAILWAY_LIVE")!="1":
        raise ValueError("explicit_live_activation_required")
    # No public network listener until config, certificate and route validation.
    host=os.environ.get("GATEWAY_PUBLIC_HOST","")
    church=os.environ.get("GATEWAY_APPROVED_TEST_CHURCH","")
    root=persistent_gateway_root("live")
    drop_privileges()
    os.environ.update({"GATEWAY_REGISTRY":str(root/"registry.json"),
        "GATEWAY_PEPPER":str(root/"pepper"),"GATEWAY_LOCAL_TEST":"0","GATEWAY_ENABLE_CONTROL":"0"})
    import gateway as gw
    import control
    from bounded_http import BoundedHTTPServer
    gw.church_id(church)
    control.check_config()
    if not gw.TARGET_HOST.endswith(".rtmp.livekit.cloud"):
        raise ValueError("trusted_livekit_host_required")
    bootstrap=os.environ.pop("GATEWAY_BOOTSTRAP_TARGET","")
    with tempfile.TemporaryDirectory(prefix="gateway-live-") as tmp:
        tmp=Path(tmp)
        cert,key=checked_files(env_secret("GATEWAY_TLS_CERT_B64",65536),env_secret("GATEWAY_TLS_KEY_B64",32768),host,tmp)
        initialize_route(root,church,bootstrap,gw)
        config=(Path("/app")/"mediamtx.yml").read_text()
        config=config.replace("/run/gateway/tls/server.key",str(key)).replace("/run/gateway/tls/server.crt",str(cert))
        if "rtmpEncryption: strict" not in config or "rtmpsAddress: :1936" not in config:
            raise ValueError("strict_media_config_required")
        private_write(tmp/"media.yml",config.encode())
        child=subprocess.Popen([sys.executable,"/app/gateway.py","serve","--config",str(tmp/"media.yml")],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        def stop(*_):
            raise SystemExit(0)
        signal.signal(signal.SIGTERM,stop)
        signal.signal(signal.SIGINT,stop)
        try:
            verify_local_media(child,host)
            class PublicControl(control.ControlHandler):
                def do_GET(self):
                    # Railway terminates HTTPS for this port. The raw TCP media
                    # listener independently terminates RTMPS using its own cert.
                    self.reply(200 if self.path=="/health" and child.poll() is None else 503,
                        {"state":"receiver_ready"} if self.path=="/health" and child.poll() is None else {"state":"unavailable"})
            print("PASS: trusted certificate and isolated receiver startup; public route still requires external verification",flush=True)
            with BoundedHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),PublicControl,max_connections=16) as server:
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
        print("Receiver activation rejected; verify required configuration, trusted TLS and isolated church",file=sys.stderr)
        sys.exit(1)
