#!/bin/bash
set -euo pipefail
bundle=com.rfgforge.solapath.staging
expected=$(printf 'Xcode 26.3\nBuild version 17C529')
test "$(xcodebuild -version)" = "$expected"
test "$(xcrun --sdk iphonesimulator --show-sdk-version)" = 26.2
test "$(xcrun --sdk iphoneos --show-sdk-version)" = 26.2
node tests/sermon-normal-app-device/prepare-web.mjs
python3 -B tests/sermon-normal-app-device/prepare-native.py prepare
native=out/recorder-ios/ios/App
base="${RUNNER_TEMP:?}/NormalRecovery"
compile() {
  xcodebuild -quiet -project "$native/App.xcodeproj" -scheme App -configuration Release \
    -destination "$1" -derivedDataPath "$2" \
    ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= build
}
compile 'generic/platform=iOS' "$base-device"
device=$(xcrun simctl list devices available --json | python3 -B tests/recorder-ios/cloud/select-device.py)
compile "platform=iOS Simulator,id=$device" "$base-simulator"
app="$base-simulator/Build/Products/Release-iphonesimulator/App.app"
python3 -B - "$app" "$base-device/Build/Products/Release-iphoneos/App.app" <<'PY'
import hashlib, json, plistlib, sys
from pathlib import Path
manifest = json.loads(Path('out/recorder-ios/normal-recovery-manifest.json').read_text())
input_config = Path('out/recorder-ios/ios/App/App/capacitor.config.json').read_bytes()
for target, platform in zip(sys.argv[1:], ('iPhoneSimulator', 'iPhoneOS'), strict=True):
    app = Path(target)
    assert (app / 'capacitor.config.json').read_bytes() == input_config
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    assert info['CFBundleSupportedPlatforms'] == [platform]
    assert info['CFBundleIdentifier'] == manifest['bundleId']
    assert 'NSMicrophoneUsageDescription' not in info and 'UIBackgroundModes' not in info
    assert not (app / 'embedded.mobileprovision').exists() and not (app / '_CodeSignature').exists()
    public = app / 'public'
    assert {p.relative_to(public).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(public.rglob('*')) if p.is_file()} == manifest['publicFileHashes']
PY
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
container=$(xcrun simctl get_app_container "$device" "$bundle" data)
report="$container/Documents"
diagnostics=out/recorder-ios/normal-recovery-diagnostics
mkdir -p "$diagnostics"
for stage in ready passed stopped; do test ! -e "$report/recovery-$stage.json"; done
wait_for_stage() {
  for ((i=0; i<200; i++)); do
    if [[ -f "$report/recovery-stopped.json" ]]; then
      cat "$report/recovery-stopped.json"
      show_startup_notes "$2"
      return 1
    fi
    if [[ -f "$report/recovery-$1.json" ]]; then return 0; fi
    if ! kill -0 "$2" 2>/dev/null; then
      printf 'Simulator app process exited before reporting %s\n' "$1" >&2
      show_startup_notes "$2"
      return 1
    fi
    sleep 1
  done
  printf 'Simulator app did not report %s within 200 seconds\n' "$1" >&2
  show_startup_notes "$2"
  return 1
}
show_startup_notes() {
  python3 -B - "$report" <<'PY'
import json, sys
from pathlib import Path
folder = Path(sys.argv[1])
stages = ('local-navigation', 'navigation-blocked', 'html-start', 'script-blocked',
          'js-timer-fired', 'js-frame-fired',
          'module-load-error', 'entry-start', 'native-audio-started', 'native-audio-ready',
          'saved-recording-verified', 'storage-ready', 'app-import-start', 'app-import-ready', 'initialization-error',
          'rehearsal-start', 'open-explore', 'open-church', 'open-assistant',
          'open-recording', 'saved-recording-button-found', 'open-transcript', 'transcript-visible', 'adopt-recording',
          'adoption-verified', 'runtime-error', 'unhandled-rejection',
          'deletion-recovery-started', 'deletion-recovery-ready',
          'deletion-list-started', 'deletion-list-ready',
          'capture-list-started', 'capture-list-ready',
          'recording-metadata-started', 'recording-metadata-ready',
          'recording-inspection-requested', 'recording-inspection-returned',
          'native-recording-inspection-entered', 'native-recording-inspection-returned',
          'native-app-active', 'native-app-inactive', 'webview-unavailable',
          'native-webview-attached', 'native-webview-detached', 'native-webview-visible',
          'native-webview-hidden', 'native-webview-sized', 'native-webview-empty',
          'snapshot-requested', 'snapshot-evaluation-failed', 'snapshot-visible',
          'snapshot-hidden', 'snapshot-root-mounted', 'snapshot-root-empty',
          'snapshot-explore', 'snapshot-church', 'snapshot-assistant', 'snapshot-splash',
          'snapshot-profile-error', 'snapshot-loading', 'snapshot-recordings-loading', 'snapshot-render-error',
          'report-ready-requested', 'report-passed-requested', 'report-stopped-requested')
result = {'status': 'NORMAL_RECOVERY_SIMULATOR_STARTUP',
          'stages': [stage for stage in stages if (folder / f'recovery-note-{stage}').is_file()]}
print(json.dumps(result))
Path('out/recorder-ios/normal-recovery-diagnostics/startup.json').write_text(json.dumps(result, indent=2) + '\n')
PY
  # This is an isolated simulator containing only the generated offline fixture.
  # No screenshot or process sample from a physical phone is collected.
  xcrun simctl io "$device" screenshot "$diagnostics/simulator.png" >/dev/null 2>&1 || true
  for stage in ready passed stopped; do
    if [[ -f "$report/recovery-$stage.json" ]]; then cp "$report/recovery-$stage.json" "$diagnostics/"; fi
  done
  if ps -p "$1" -o comm= | grep -Eq '/CoreSimulator/Devices/.*/App\.app/App$'; then
    sample "$1" 1 -file "$diagnostics/app-sample.txt" >/dev/null 2>&1 || true
  fi
  ps -Ao pid,ppid,%cpu,rss,comm | awk '/WebKit.WebContent/ && !/awk/' > "$diagnostics/web-processes.txt"
  while read -r web_pid _; do
    [[ "$web_pid" =~ ^[0-9]+$ ]] || continue
    sample "$web_pid" 1 -file "$diagnostics/web-sample-$web_pid.txt" >/dev/null 2>&1 || true
  done < "$diagnostics/web-processes.txt"
}
first_launch=$(xcrun simctl launch "$device" "$bundle")
first_pid=${first_launch##*: }
[[ "$first_pid" =~ ^[0-9]+$ ]]
wait_for_stage ready "$first_pid"
xcrun simctl terminate "$device" "$bundle"
rm -f "$report"/recovery-note-*
second_launch=$(xcrun simctl launch "$device" "$bundle")
second_pid=${second_launch##*: }
[[ "$second_pid" =~ ^[0-9]+$ ]]
wait_for_stage passed "$second_pid"
xcrun simctl terminate "$device" "$bundle"
python3 -B - "$report" "${first_launch##*: }" "${second_launch##*: }" <<'PY'
import json, sys
from pathlib import Path
root = Path(sys.argv[1])
ready, passed = (json.loads((root / f'recovery-{stage}.json').read_text()) for stage in ('ready', 'passed'))
manifest = json.loads(Path('out/recorder-ios/normal-recovery-manifest.json').read_text())
assert ready['detail'] == 'normal_routes_and_saved_transcript'
assert passed['detail'] == 'normal_routes_transcript_reopen_and_capture_adoption'
for record, pid in zip((ready, passed), sys.argv[2:], strict=True):
    assert record['pid'] == int(pid) and record['sourcePrefix'] == manifest['sourceCommit'][:12]
    assert record['simulator'] is True and record['physicalQualified'] is False
assert ready['pid'] != passed['pid'] and ready['nonce'] != passed['nonce']
receipt = {'status': 'PASS', 'manifest': manifest, 'first': ready, 'second': passed,
           'ownerOnlyDelivery': False, 'signed': False, 'physicalQualified': False, 'realProviderCalls': 0}
Path('out/recorder-ios/normal-recovery-simulator.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({key: value for key, value in receipt.items() if key != 'manifest'}))
PY
