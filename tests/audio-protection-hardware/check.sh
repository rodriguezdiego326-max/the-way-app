#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(uname -s)" = Darwin
test "${GITHUB_REF:-}" = refs/heads/codex/a17-audio-protection-hardware
test "$(git rev-parse HEAD)" = "${GITHUB_SHA:?}"
out=out/hardware-audio-protection
test ! -e "$out"
mkdir -p "$out/HardwareProtectionFixture.app"
python3 -B -m unittest discover -s tests/audio-protection-hardware -p "test_*.py"
src=plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift
# Do not transform or bypass the strict shipping cache in this target.
expected=5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f
actual=$(shasum -a 256 "$src" | awk '{print $1}')
test "$actual" = "$expected"
python3 tests/audio-protection-hardware/generate.py "$out/generated.wav"
/usr/bin/afconvert -f m4af -d aac -b 48000 -c 1 "$out/generated.wav" "$out/HardwareProtectionFixture.app/generated.m4a"
fixture=$(shasum -a 256 "$out/HardwareProtectionFixture.app/generated.m4a" | awk '{print $1}')
python3 - "$out" "$GITHUB_SHA" "$actual" "$fixture" <<'PY'
import json, plistlib, sys
from pathlib import Path
out, source, cache, fixture = sys.argv[1:]
out=Path(out)
app=out/"HardwareProtectionFixture.app"
text=Path("tests/audio-protection-hardware/ProtectionFixture.swift").read_text()
for token, value in (("SOURCE_COMMIT_PLACEHOLDER", source), ("CACHE_SHA_PLACEHOLDER", cache), ("FIXTURE_SHA_PLACEHOLDER", fixture)):
    assert text.count(token)==1
    text=text.replace(token, value)
(out/"ProtectionFixture.swift").write_text(text)
with (app/"Info.plist").open("wb") as f:
    plistlib.dump(dict(CFBundleIdentifier="org.solapath.fixture.audioprotection",CFBundleExecutable="HardwareProtectionFixture",
        CFBundleName="Protection Fixture",CFBundleDisplayName="Protection Fixture",CFBundlePackageType="APPL",
        CFBundleVersion="1",CFBundleShortVersionString="1.0",MinimumOSVersion="17.0",
        UIDeviceFamily=[1],LSRequiresIPhoneOS=True,UILaunchScreen={}),f)
PY
sdk="$(xcrun --sdk iphoneos --show-sdk-path)"
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -sdk "$sdk" -target arm64-apple-ios17.0 \
  "$src" "$out/ProtectionFixture.swift" -o "$out/HardwareProtectionFixture.app/HardwareProtectionFixture"
# An unsigned device-target compile, not a physical test or signed installable artifact.
file "$out/HardwareProtectionFixture.app/HardwareProtectionFixture" | grep 'arm64'
test ! -d "$out/HardwareProtectionFixture.app/_CodeSignature"
python3 - "$out" "$GITHUB_SHA" "$actual" "$fixture" <<'PY'
import hashlib,json,sys
from pathlib import Path
out,source,cache,fixture=sys.argv[1:]
out=Path(out)
digest=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
result=dict(schemaVersion=1,sourceCommit=source,shippingCacheSha256=cache,fixtureSha256=fixture,
    generatedHarnessSha256=digest(out/"ProtectionFixture.swift"),executableSha256=digest(out/"HardwareProtectionFixture.app/HardwareProtectionFixture"),
    architecture="arm64-apple-ios17.0",unsignedDeviceCompile=True,physicalQualification=False,
    lockEnforcementVerified=False,shareVerified=False,releaseReady=False,realProviderCalls=0)
(out/"compile-receipt.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps(result))
PY
