#!/usr/bin/env bash
# Disposable host-network Docker test; no real keys, no production endpoint.
set -euo pipefail
cd "$(dirname "$0")"
TMP=$(mktemp -d)
SRC="solapath-gateway-test-$$"
SINK="solapath-gateway-sink-$$"
PUB=""
cleanup() {
  rc=$?
  if [[ "$rc" != 0 ]]; then
    echo 'Disposable fixture diagnostics (synthetic media and keys only)'
    docker logs "$SRC" 2>&1 || true
    docker logs "$SINK" 2>&1 || true
    cat "$TMP/publisher.log" 2>/dev/null || true
    cat "$TMP/probe.log" 2>/dev/null || true
  fi
  if [[ -n "$PUB" ]]; then kill "$PUB" 2>/dev/null || true; fi
  docker rm -f "$SRC" "$SINK" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
export GATEWAY_REGISTRY="$TMP/registry.json" GATEWAY_PEPPER="$TMP/pepper"
python3 - <<'PY'
import os,json
from pathlib import Path
from gateway import key_digest
church="11111111-1111-4111-8111-111111111111"
key="fixture-dedicated-test-key-12345"
pepper=os.urandom(32)
for file,data in [(Path(os.environ["GATEWAY_PEPPER"]),pepper),(Path(os.environ["GATEWAY_REGISTRY"]),json.dumps({church:{"enabled":True,"key_digest":key_digest(pepper,church,key),"target":"rtmp://127.0.0.1:1938/live/sink"}}).encode())]:
    with os.fdopen(os.open(file,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),"wb") as f: f.write(data)
PY
sed -e 's/logLevel: error/logLevel: info/' -e 's/rtmpEncryption: strict/rtmpEncryption: "no"/' -e '/rtmpsAddress:/a\rtmpAddress: 127.0.0.1:1935' mediamtx.yml > "$TMP/test.yml"
cat > "$TMP/sink.yml" <<'YAML'
logLevel: info
rtsp: no
rtmp: yes
rtmpAddress: 127.0.0.1:1938
hls: no
webrtc: no
srt: no
paths:
  live/sink:
YAML
docker build -t solapath-gateway-ci .
docker run -d --name "$SINK" --network host -v "$TMP/sink.yml:/mediamtx.yml:ro" bluenviron/mediamtx:1.15.6 >/dev/null
docker run -d --name "$SRC" --network host --user "$(id -u):$(id -g)" --read-only --cap-drop ALL --security-opt no-new-privileges -v "$TMP:/run/gateway:ro" -e GATEWAY_LOCAL_TEST=1 solapath-gateway-ci serve --config /run/gateway/test.yml >/dev/null
python3 - <<'PY'
import socket,time
for port in [1935,1938,9091]:
    for n in range(50):
        try:
            with socket.create_connection(("127.0.0.1",port),.2): break
        except OSError: time.sleep(.2)
    else: raise SystemExit("gateway or sink did not start")
PY
BASE=rtmp://127.0.0.1:1935/live/11111111-1111-4111-8111-111111111111
# Wrong credential must not publish.
# Some FFmpeg builds return 0 after an RTMP server rejects publishing.
# Require the server-side denial AND no downstream stream, not exit status.
timeout 10 ffmpeg -nostdin -hide_banner -loglevel error -re -f lavfi -i sine=frequency=440 -t 2 -c:a aac -f flv "$BASE/fixture-wrong-key-000000000000" >/dev/null 2>&1 || true
if ! docker logs "$SRC" 2>&1 | grep -q 'TEST publish denied'; then
  echo "FAIL: no verified authorization denial"; exit 1
fi
if docker logs "$SRC" 2>&1 | grep -q 'TEST publish allowed'; then
  echo "FAIL: wrong key passed authorization"; exit 1
fi
if timeout 4 ffprobe -v error -show_entries stream=codec_type -of csv=p=0 rtmp://127.0.0.1:1938/live/sink >/dev/null 2>&1; then
  echo "FAIL: unauthorized downstream media"; exit 1
fi
echo "PASS: invalid key rejected by actual HTTP auth hook, no downstream media"
# Synthetic audio AND video enter; only audio is relayed.
ffmpeg -nostdin -hide_banner -loglevel error -re -f lavfi -i sine=frequency=440:sample_rate=48000 -re -f lavfi -i color=c=black:s=160x120:r=10 -t 90 -c:a aac -c:v libx264 -preset ultrafast -tune zerolatency -g 10 -f flv "$BASE/fixture-dedicated-test-key-12345" >"$TMP/publisher.log" 2>&1 &
PUB=$!
RESULT=""
for n in $(seq 1 20); do
  RESULT=$(timeout 4 ffprobe -v error -analyzeduration 1000000 -probesize 65536 -show_entries stream=codec_type -of csv=p=0 rtmp://127.0.0.1:1938/live/sink 2>"$TMP/probe.log" || true)
  if ! kill -0 "$PUB" 2>/dev/null; then echo "FAIL: synthetic publisher exited prematurely"; exit 1; fi
  if [[ "$RESULT" == "audio" ]]; then break; fi
  sleep 1
done
if [[ "$RESULT" != "audio" ]]; then printf "FAIL: expected audio-only relay; received codec types: %s\n" "$RESULT"; exit 1; fi
docker logs "$SRC" 2>&1 | grep -q "TEST publish allowed"
echo "PASS: custom key accepted, incoming audio relayed, video omitted"
kill "$PUB" 2>/dev/null || true
wait "$PUB" 2>/dev/null || true
PUB=""
sleep 3
if timeout 5 ffprobe -v error -show_entries stream=codec_type -of csv=p=0 rtmp://127.0.0.1:1938/live/sink >/dev/null 2>&1; then
  echo "FAIL: relay remained after source disconnected"; exit 1
fi
echo "PASS: publisher disconnect stopped relay"
