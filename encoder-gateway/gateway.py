"""Isolated custom-key push gateway. No public registration or playback API."""
import argparse
import getpass
import fcntl
import time
import hashlib
import hmac
import ipaddress
import json
import os
import re
import signal
import subprocess
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

KEY_RE = re.compile(r"[A-Za-z0-9_-]{24,128}\Z")
PATH_RE = re.compile(r"live/([0-9a-f-]{36})/([A-Za-z0-9_-]{24,128})\Z")
DIGEST_RE = re.compile(r"[a-f0-9]{64}\Z")
CONFIG = Path(os.environ.get("GATEWAY_REGISTRY", "/run/gateway/registry.json"))
PEPPER = Path(os.environ.get("GATEWAY_PEPPER", "/run/gateway/pepper"))
TARGET_HOST = os.environ.get("GATEWAY_LIVEKIT_HOST", "")
TEST_MODE = os.environ.get("GATEWAY_LOCAL_TEST") == "1"

def church_id(value):
    try:
        parsed = str(uuid.UUID(value))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("invalid_church") from None
    if parsed != value:
        raise ValueError("invalid_church")
    return parsed

def parse_path(path):
    match = PATH_RE.fullmatch(path) if isinstance(path, str) else None
    if not match:
        raise ValueError("invalid_path")
    return church_id(match[1]), match[2]

def key_digest(pepper, church, key):
    if len(pepper) < 32 or not isinstance(key, str) or not KEY_RE.fullmatch(key):
        raise ValueError("invalid_key")
    return hmac.new(pepper, (church_id(church) + ":" + key).encode(), hashlib.sha256).hexdigest()

def target_url(value, allowed_host, local_test=False):
    if not isinstance(value, str) or not value or len(value) > 2048 or any(c.isspace() for c in value):
        raise ValueError("invalid_relay_destination")
    parsed = urlsplit(value)
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("invalid_relay_destination")
    if local_test:
        if parsed.scheme != "rtmp" or parsed.hostname != "127.0.0.1" or parsed.port != 1938:
            raise ValueError("invalid_test_destination")
    else:
        if not allowed_host or parsed.scheme != "rtmps" or parsed.hostname != allowed_host or parsed.port not in (None, 443, 1936, 1937):
            raise ValueError("invalid_relay_destination")
        if not re.fullmatch(r"[a-z0-9.-]+", allowed_host) or "." not in allowed_host:
            raise ValueError("invalid_relay_destination")
        try:
            ipaddress.ip_address(allowed_host)
        except ValueError:
            pass
        else:
            raise ValueError("invalid_relay_destination")
    if not re.fullmatch(r"/[A-Za-z0-9_/-]{1,512}", parsed.path) or "//" in parsed.path:
        raise ValueError("invalid_relay_destination")
    return value

def read_private(path):
    # This candidate is single-host and trusts only its protected local filesystem.
    if path.is_symlink() or path.stat().st_mode & 0o077:
        raise ValueError("insecure_registry_permissions")
    return path.read_bytes()

def route_for(path, registry, pepper, allowed_host, local_test=False):
    church, key = parse_path(path)
    entry = registry.get(church)
    if not isinstance(entry, dict) or entry.get("enabled") is not True:
        raise ValueError("unauthorized")
    expected = entry.get("key_digest", "")
    if not isinstance(expected, str) or not DIGEST_RE.fullmatch(expected):
        raise ValueError("unauthorized")
    if not hmac.compare_digest(expected, key_digest(pepper, church, key)):
        raise ValueError("unauthorized")
    return target_url(entry.get("target"), allowed_host, local_test)

def load_route(path):
    return route_for(path, json.loads(read_private(CONFIG)), read_private(PEPPER), TARGET_HOST, TEST_MODE)

def authorized(request, lookup=load_route):
    if not isinstance(request, dict) or request.get("query") not in ("", None):
        return False
    action, protocol = request.get("action"), request.get("protocol")
    # Public clients can ONLY publish via the configured RTMP(S) listener.
    # RTSP reads are restricted to the local relay process namespace.
    if action == "publish" and protocol == "rtmp":
        pass
    elif action == "read" and protocol == "rtsp" and request.get("ip") in ("127.0.0.1", "::1"):
        pass
    else:
        return False
    try:
        lookup(request.get("path"))
        return True
    except Exception:
        return False

class AuthHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # HTTP payload/path/credentials never emitted.
    def do_POST(self):
        if self.path != "/auth":
            self.send_response(404)
            self.end_headers()
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError("invalid_request")
            self.connection.settimeout(3)
            request = json.loads(self.rfile.read(length))
            result = authorized(request)
        except Exception:
            result = False
        if TEST_MODE and isinstance(locals().get('request'), dict):
            action = request.get('action')
            if action in ('publish', 'read'):
                print('TEST ' + action + ' ' + ('allowed' if result else 'denied'), flush=True)
        self.send_response(204 if result else 403)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

def relay_command(path, destination):
    parse_path(path)
    return [
        "/usr/bin/ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
        "-rtsp_transport", "tcp", "-timeout", "10000000",
        "-analyzeduration", "1000000", "-probesize", "65536",
        "-i", "rtsp://127.0.0.1:8554/" + path,
        "-map", "0:a:0", "-vn", "-sn", "-dn", "-c:a", "aac",
        "-ac", "1", "-ar", "48000", "-b:a", "96k",
        "-f", "flv", "-flvflags", "no_duration_filesize",
        *(["-tls_verify", "1", "-verifyhost", urlsplit(destination).hostname, "-ca_file", "/etc/ssl/certs/ca-certificates.crt"] if destination.startswith("rtmps://") else []), destination,
    ]

def relay():
    # Only invoked on an incoming publication. Never pull an external URL.
    path = os.environ.get("MTX_PATH", "")
    # MediaMTX stops this hook when the incoming publisher disconnects.
    # Retry transient relay failures at most three times; never pull an external source.
    stopped = threading.Event()
    child = None
    def stop(*_):
        stopped.set()
        if child is not None and child.poll() is None:
            child.terminate()
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        for attempt in range(4):
            if stopped.is_set():
                break
            argv = relay_command(path, load_route(path))
            if TEST_MODE:
                print('TEST relay started', flush=True)
            child = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=None if TEST_MODE else subprocess.DEVNULL)
            if stopped.is_set():
                child.terminate()
            while child.poll() is None and not stopped.wait(.25):
                pass
            if stopped.is_set():
                break
            if TEST_MODE:
                print('TEST relay exited ' + str(child.returncode), flush=True)
            if attempt == 3 or stopped.wait(2 ** (attempt + 1)):
                break
    finally:
        if child is not None and child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()

def write_registry(registry):
    temp = CONFIG.with_suffix('.new')
    fd = os.open(temp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, 'w') as out:
            json.dump(registry, out)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, CONFIG)
    finally:
        if temp.exists():
            temp.unlink()


def update_registry(change):
    # Same lock for operator commands and the authenticated API; one host only.
    fd = os.open(CONFIG.with_suffix('.lock'), os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        registry = json.loads(read_private(CONFIG)) if CONFIG.exists() else {}
        result = change(registry)
        write_registry(registry)
        return result
    finally:
        os.close(fd)


def stage(args):
    church = church_id(args.church)
    destination = target_url(getpass.getpass('Private existing RTMPS relay destination: '), TARGET_HOST, TEST_MODE)
    def add(registry):
        if church in registry:
            raise ValueError('existing_registration_stop_and_review_required')
        registry[church] = {'target': destination, 'enabled': False}
    update_registry(add)
    print('Church staged for authorized in-app registration.')


def register(args):
    church = church_id(args.church)
    # Explicitly confirm this is a dedicated, church-controlled publishing key.
    if not args.confirm_dedicated_key:
        raise ValueError("dedicated_key_confirmation_required")
    key = getpass.getpass("Dedicated encoder key: ")
    if key != getpass.getpass("Confirm encoder key: "):
        raise ValueError("key_confirmation_mismatch")
    destination = target_url(getpass.getpass("Existing private RTMPS relay destination: "), TARGET_HOST, TEST_MODE)
    pepper = read_private(PEPPER)
    def add(registry):
        if church in registry:
            raise ValueError("existing_registration_stop_and_review_required")
        registry[church] = {"key_digest": key_digest(pepper, church, key), "target": destination, "enabled": True}
    update_registry(add)
    print("Registration saved. No encoder connected yet.")

def serve(config_path):
    # Fail closed before opening the media listener.
    registry = json.loads(read_private(CONFIG))
    if not isinstance(registry, dict) or len(read_private(PEPPER)) < 32:
        raise ValueError("invalid_registry")
    server = ThreadingHTTPServer(("127.0.0.1", 9091), AuthHandler)
    server.daemon_threads = True
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    control_server = None
    if os.environ.get('GATEWAY_ENABLE_CONTROL') == '1' and not TEST_MODE:
        from control import start_control
        control_server = start_control()
    child = subprocess.Popen(["/mediamtx", config_path], stdout=None if TEST_MODE else subprocess.DEVNULL, stderr=None if TEST_MODE else subprocess.DEVNULL)
    def shutdown(*_):
        child.terminate()
    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    try:
        return child.wait()
    finally:
        server.shutdown()
        server.server_close()
        if control_server is not None:
            control_server.shutdown()
            control_server.server_close()

def main():
    parser = argparse.ArgumentParser()
    actions = parser.add_subparsers(dest="action", required=True)
    run = actions.add_parser("serve")
    run.add_argument("--config", default="/app/mediamtx.yml")
    actions.add_parser("relay")
    staging = actions.add_parser("stage")
    staging.add_argument("--church", required=True)
    reg = actions.add_parser("register")
    reg.add_argument("--church", required=True)
    reg.add_argument("--confirm-dedicated-key", action="store_true")
    args = parser.parse_args()
    try:
        if args.action == "relay":
            relay()
        elif args.action == "stage":
            stage(args)
        elif args.action == "register":
            register(args)
        else:
            return serve(args.config)
    except Exception:
        # Never log an exception containing a path, destination, or credential.
        print("Gateway operation failed; inspect non-secret configuration and health.", file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
