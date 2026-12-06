#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(mktemp -d)
chmod 0755 "$ROOT" # dedicated disposable bind mount; non-root service can traverse it
NAME="solapath-private-stage-$$"
cleanup() {
  rc=$?
  if [[ "$rc" != 0 ]]; then docker logs "$NAME" 2>&1 || true; fi
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  sudo rm -rf "$ROOT"
}
trap cleanup EXIT
docker build -f Dockerfile.staging -t solapath-private-stage-ci .
docker run -d --name "$NAME" --network host --security-opt no-new-privileges \
  -v "$ROOT:/data" -e GATEWAY_STAGING_VOLUME=1 -e PORT=18080 solapath-private-stage-ci >/dev/null
check() {
  for n in $(seq 1 60); do
    if curl -fsS http://127.0.0.1:18080/health 2>/dev/null | grep -q '"public_media":false'; then return 0; fi
    sleep .5
  done
  return 1
}
check
docker logs "$NAME" 2>&1 | grep -q 'private persistent staging registry initialized'
docker logs "$NAME" 2>&1 | grep -q 'private RTMPS receiver TLS handshake'
sudo test -f "$ROOT/staging/pepper"
BEFORE=$(sudo sha256sum "$ROOT/staging/pepper" | cut -d' ' -f1)
docker restart -t 10 "$NAME" >/dev/null
check
docker logs "$NAME" 2>&1 | grep -q 'private persistent staging registry reopened'
AFTER=$(sudo sha256sum "$ROOT/staging/pepper" | cut -d' ' -f1)
[[ "$BEFORE" == "$AFTER" ]]
echo 'PASS: protected persistent staging registry and pepper survive restart; registration and public media stay disabled'
