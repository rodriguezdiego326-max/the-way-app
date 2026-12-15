#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "${GITHUB_REF:-}" = refs/heads/codex/a17-fixture-prepare-diagnostic
test "$(git rev-parse HEAD)" = "${GITHUB_SHA:?}"
out=out/fixture-prepare-diagnostic
test ! -e "$out"
mkdir -p "$out"
private="$(mktemp -d)"
trap 'rm -rf "$private"' EXIT
python3 -B -m unittest discover -s tests/audio-protection-hardware -p 'test_*.py'
python3 tests/audio-protection-hardware/generate.py "$private/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$private/generated.wav" "$private/generated.m4a"
python3 tests/audio-protection-hardware/prepare_diagnostic_project.py "$private/project" "$GITHUB_SHA" \
  plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift \
  tests/audio-protection-hardware/ProtectionFixtureDiagnostics.swift "$private/generated.m4a" "$private/manifest.json"
swiftc "$private/project/OriginalAudioExportCache.swift" tests/audio-protection-hardware/DiagnosticTraceChecks.swift -o "$private/trace-smoke"
"$private/trace-smoke"
xcodebuild -quiet -project "$private/project/HardwareProtectionFixture.xcodeproj" -scheme HardwareProtectionFixture \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$private/derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= ARCHS=arm64 build
app="$private/derived/Build/Products/Release-iphoneos/HardwareProtectionFixture.app"
file "$app/HardwareProtectionFixture" | grep arm64
python3 tests/audio-protection-hardware/verify_diagnostic_package.py "$app" "$private/manifest.json" "$out/package-receipt.json"
