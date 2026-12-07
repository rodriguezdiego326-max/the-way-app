"""Private, empty-registry TLS startup check. Never enroll churches or accept public media."""
import json
import os
import signal
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import threading
import hashlib
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

def private_write(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
        f.write(data)

def persistent_gateway_root(name):
    """Use a dedicated directory on an explicit Linux volume mount."""
    if name not in ("staging","live"):
        raise RuntimeError("invalid_gateway_volume_directory")
    mount = Path("/data")
    # os.path.ismount can miss same-device bind mounts in containers.
    mounted = any(line.split()[4] == "/data" for line in Path("/proc/self/mountinfo").read_text().splitlines() if len(line.split())>4)
    if not mount.is_dir() or mount.is_symlink() or not mounted:
        raise RuntimeError("gateway_volume_not_mounted")
    root = mount / name
    try:
        root.mkdir(mode=0o700)
        if os.getuid() == 0:
            os.chown(root,10001,10001)
    except FileExistsError:
        pass
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 10001 or info.st_mode & 0o077:
        raise RuntimeError("unsafe_staging_directory")
    return root

def persistent_staging_root():
    return persistent_gateway_root("staging")

def drop_privileges():
    if os.getuid() == 0:
        os.setgroups([])
        os.setgid(10001)
        os.setuid(10001)
    if os.getuid() != 10001:
        raise RuntimeError("gateway_uid_required")

def staging_state(root):
    registry,pepper = root/"registry.json",root/"pepper"
    if registry.exists() != pepper.exists():
        raise RuntimeError("partial_staging_state")
    existed=registry.exists()
    if not existed:
        private_write(registry,b"{}")
        private_write(pepper,os.urandom(32))
    for file in (registry,pepper):
        info=file.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
            raise RuntimeError("unsafe_staging_state")
    if json.loads(registry.read_text())!={} or len(pepper.read_bytes())!=32:
        raise RuntimeError("nonempty_or_invalid_staging_registry")
    return registry,pepper,existed

def smoke(cert, child, hostname='localhost', trusted=False, port=1936):
    context = ssl.create_default_context() if trusted else ssl.create_default_context(cafile=str(cert))
    for _ in range(40):
        if child.poll() is not None:
            raise RuntimeError("receiver_exited")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1) as conn:
                with context.wrap_socket(conn, server_hostname=hostname) as tls:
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
    if trusted:
        print("PASS: trusted encoder.solapath.app certificate, matching private key and private TLS handshake", flush=True)

def certificate_mode(root):
    """Explicit private preflight; never open a public port or enroll a church."""
    mode = os.environ.get("GATEWAY_STAGING_VERIFY_TLS","0")
    if mode not in ("0","1"):
        raise ValueError("invalid_certificate_check_mode")
    if mode == "1":
        # Lazy import avoids a circular import during module initialization.
        from railway_receiver import checked_files, env_secret, CertificateError, CERTIFICATE_CODES
        try:
            cert = env_secret("GATEWAY_TLS_CERT_B64",65536)
            key = env_secret("GATEWAY_TLS_KEY_B64",32768)
            certfile,keyfile=checked_files(cert,key,"encoder.solapath.app",root)
            return certfile,keyfile,"encoder.solapath.app",True
        except CertificateError as exc:
            code = str(exc) if str(exc) in CERTIFICATE_CODES else "certificate_verification_failed"
            print("FAIL: certificate preflight [" + code + "]",file=sys.stderr,flush=True)
            raise
        except Exception:
            print("FAIL: certificate preflight [certificate_verification_failed]",file=sys.stderr,flush=True)
            raise
        finally:
            os.environ.pop("GATEWAY_TLS_CERT_B64",None)
            os.environ.pop("GATEWAY_TLS_KEY_B64",None)
    # Strip saved real certificate secrets even when not checking them; the
    # staging media child does not need these in its environment.
    os.environ.pop("GATEWAY_TLS_CERT_B64",None)
    os.environ.pop("GATEWAY_TLS_KEY_B64",None)
    cert,key=root/"server.crt",root/"server.key"
    subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
        "-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost",
        "-keyout",str(key),"-out",str(cert)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    os.chmod(key,0o600)
    return cert,key,"localhost",False

def public_probe_mode(trusted):
    mode=os.environ.get("GATEWAY_STAGING_PUBLIC_TLS_PROBE","0")
    if mode not in ("0","1"):
        raise ValueError("invalid_public_probe_mode")
    if mode=="1" and (not trusted or os.environ.get("GATEWAY_ENABLE_CONTROL","0")!="0" or os.environ.get("GATEWAY_RAILWAY_LIVE","0")!="0"):
        raise ValueError("public_probe_requires_trusted_private_staging")
    return mode=="1"

def public_tls_probe(cert,key,hostname,stop):
    """Temporary TLS-only socket, not an RTMP listener, no registration or media.

    Reach the actual public Railway TCP route from the deployed container. The
    listener accepts a TLS handshake and closes immediately. No payload, key,
    request body, or peer address is read/logged. It closes after success or a
    bounded 45-second window, while private staging remains healthy.
    """
    done=threading.Event()
    server_thread=None
    listener=None
    try:
        # Fixed, previously provisioned route; fail closed on unexpected config.
        if hostname!="encoder.solapath.app" or os.environ.get("RAILWAY_TCP_PROXY_PORT")!="46286" or os.environ.get("RAILWAY_TCP_APPLICATION_PORT")!="1936":
            print("FAIL: public TLS probe [unexpected_route]",flush=True)
            return
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version=ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(cert,key,password="")
        listener=socket.create_server(("::",1936),family=socket.AF_INET6,dualstack_ipv6=True,backlog=8)
        listener.settimeout(.5)
        def serve():
            end=time.monotonic()+45
            while not done.is_set() and not stop.is_set() and time.monotonic()<end:
                try:
                    conn,_=listener.accept()
                except (OSError,TimeoutError):
                    continue
                try:
                    with conn:
                        conn.settimeout(1)
                        with ctx.wrap_socket(conn,server_side=True):
                            pass
                except (OSError,ssl.SSLError):
                    pass
        server_thread=threading.Thread(target=serve,daemon=True)
        server_thread.start()
        client=ssl.create_default_context()
        expected=hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text().split("-----END CERTIFICATE-----",1)[0]+"-----END CERTIFICATE-----")).digest()
        end=time.monotonic()+40
        while time.monotonic()<end and not stop.is_set():
            try:
                with socket.create_connection((hostname,46286),timeout=3) as conn:
                    with client.wrap_socket(conn,server_hostname=hostname) as tls:
                        if hashlib.sha256(tls.getpeercert(binary_form=True)).digest()!=expected:
                            raise ssl.SSLError("certificate_mismatch")
                        if tls.version() not in ("TLSv1.2","TLSv1.3"):
                            raise ssl.SSLError("unsupported_tls")
                print("PASS: public DNS/TCP/TLS route to encoder.solapath.app:46286 using installed certificate; no media or registration exposed",flush=True)
                return
            except (OSError,ssl.SSLError):
                stop.wait(2)
        print("FAIL: public TLS probe [public_route_unverified]",flush=True)
    except Exception:
        print("FAIL: public TLS probe [probe_startup_failed]",flush=True)
    finally:
        done.set()
        if listener is not None:
            listener.close()
        if server_thread is not None:
            server_thread.join(timeout=2)
        print("Public TLS probe closed; private staging only",flush=True)

def main():
    persistent = persistent_staging_root() if os.environ.get("GATEWAY_STAGING_VOLUME")=="1" else None
    drop_privileges()
    with tempfile.TemporaryDirectory(prefix="gateway-private-") as root:
        root = Path(root)
        cert,key,hostname,trusted=certificate_mode(root)
        public_probe=public_probe_mode(trusted)
        private_port=1937 if public_probe else 1936
        registry,pepper,existed = staging_state(persistent or root)
        if persistent is not None:
            print("PASS: private persistent staging registry " + ("reopened" if existed else "initialized"),flush=True)
        config = (Path("/app")/"mediamtx.yml").read_text()
        config = config.replace("rtmpsAddress: :1936", f"rtmpsAddress: 127.0.0.1:{private_port}")
        config = config.replace("/run/gateway/tls/server.key",str(key)).replace("/run/gateway/tls/server.crt",str(cert))
        if f"rtmpsAddress: 127.0.0.1:{private_port}" not in config:
            raise RuntimeError("private_binding_missing")
        private_write(root/"media.yml",config.encode())
        env = {**os.environ, "GATEWAY_REGISTRY":str(registry), "GATEWAY_PEPPER":str(pepper),
               "GATEWAY_LOCAL_TEST":"0", "GATEWAY_ENABLE_CONTROL":"0", "GATEWAY_LIVEKIT_HOST":""}
        child = subprocess.Popen([sys.executable,"/app/gateway.py","serve","--config",str(root/"media.yml")],env=env)
        def stop(*_):
            raise SystemExit(0)
        signal.signal(signal.SIGTERM,stop)
        signal.signal(signal.SIGINT,stop)
        probe_stop=threading.Event()
        probe_thread=None
        try:
            smoke(cert,child,hostname,trusted,private_port)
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
                if public_probe:
                    probe_thread=threading.Thread(target=public_tls_probe,args=(cert,key,hostname,probe_stop),daemon=True)
                    probe_thread.start()
                while child.poll() is None:
                    server.handle_request()
            raise RuntimeError("receiver_exited")
        finally:
            probe_stop.set()
            if probe_thread is not None:
                probe_thread.join(timeout=5)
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
