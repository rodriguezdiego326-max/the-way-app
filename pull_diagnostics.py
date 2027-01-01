"""Classify private Docker pull errors without emitting provider log data."""
import sys,re
from pathlib import Path

def classify(rc, log):
    msg = log.lower()
    if rc == 124 or rc == 137:
        return "timeout_or_killed"
    if any(s in msg for s in ("toomanyrequests", "too many requests", "rate limit")) or re.search(r"\b(?:http(?:/\d(?:\.\d)?)?|status(?: code)?|response(?: code)?)\s*[:=]?\s*429\b", msg):
        return "registry_throttled"
    if any(s in msg for s in ("manifest unknown", "manifest not found", "no matching manifest", "not found: manifest")):
        return "manifest_unavailable"
    if any(s in msg for s in ("unauthorized", "authentication required", "denied", "forbidden", "403", "401")):
        return "registry_access_denied"
    if any(s in msg for s in ("no space left", "disk quota exceeded")):
        return "local_disk_capacity"
    if any(s in msg for s in ("digest mismatch", "unexpected digest", "verification failed")):
        return "digest_verification_failed"
    if any(s in msg for s in ("no such host", "temporary failure in name resolution", "tls", "x509", "connection refused", "connection reset", "network is unreachable", "i/o timeout", "unexpected eof", "context deadline exceeded", "proxyconnect", "502", "503", "504")):
        return "network_or_registry_unavailable"
    return "unclassified"

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(2)
    print(classify(int(sys.argv[1]), Path(sys.argv[2]).read_text(errors="replace")))
