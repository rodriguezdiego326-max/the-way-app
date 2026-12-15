#!/bin/bash
set -euo pipefail
number=339
[[ "$#" == 0 && "${GITHUB_REF:-}" == refs/heads/codex/a17-combined-recovery-qualification && "${GITHUB_ACTIONS:-}" == true && -z "${CM_BUILD_DIR:-}" && -z "${EXPECTED_BUILD_NUMBER:-}" ]]
DEVELOPER_DIR=$(python3 -B tests/sermon-app-native/verify.py xcode)
export DEVELOPER_DIR
python3 -B tests/sermon-screen-device/package.py simulator
node tests/sermon-recovery-only/prepare.mjs
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
cd out/recorder-ios
bundle=com.rfgforge.solapath.staging
device=$(xcrun simctl list devices available --json | python3 -B ../../tests/recorder-ios/cloud/select-device.py)
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$RUNNER_TEMP/RecoveryOnlyDerived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= build
app="$RUNNER_TEMP/RecoveryOnlyDerived/Build/Products/Release-iphonesimulator/App.app"
python3 -B ../../scripts/verify-staging-export-ios.py --check-simulator "$app" "$number"
cmp www/main.js "$app/public/main.js"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data=$(xcrun simctl get_app_container "$device" "$bundle" data)
report="$data/Documents/RecoveryOnlyEvidence/recovery-only-result.json"
test ! -e "$report"
marker="$data/Documents/RecoveryOnlyEvidence/restart-ready.json"
test ! -e "$marker"
first_launch=$(xcrun simctl launch "$device" "$bundle")
echo "$first_launch"
first_pid=${first_launch##*: }
[[ "$first_pid" =~ ^[0-9]+$ ]]
seeded=false
for ((i=0;i<120;i++)); do
  if [[ -f "$marker" ]]; then seeded=true; break; fi
  if [[ -f "$report" ]]; then cp "$report" recovery-only-result.json; cat "$report"; exit 1; fi
  sleep 1
done
$seeded || { echo 'Restart seed timed out'; exit 1; }
cp "$marker" recovery-only-restart-ready.json
xcrun simctl terminate "$device" "$bundle"
second_launch=$(xcrun simctl launch "$device" "$bundle")
echo "$second_launch"
second_pid=${second_launch##*: }
[[ "$second_pid" =~ ^[0-9]+$ && "$second_pid" != "$first_pid" ]]
completed=false
for ((i=0;i<600;i++)); do
  if [[ -f "$report" ]]; then completed=true; break; fi
  sleep 1
done
$completed || { echo 'Screen check result timed out'; exit 1; }
cp "$report" recovery-only-result.json
xcrun simctl terminate "$device" "$bundle"
test ! -e "$data/Documents/ScreenCheckEvidence/result.json"
test ! -e simulator-result.json
python3 -B - "$number" "$first_pid" "$second_pid" <<'PYTHON'
import json,sys,subprocess
r=json.load(open('recovery-only-result.json'));print(json.dumps(r))
assert r['status']=='RECOVERY_ONLY_PASS' and r['qualificationScope']=='SIMULATOR_RECOVERY_ONLY',r
assert all(r[k] is False for k in ['exportProtectionQualified','signingEligible','releaseReady']),r
assert r['sourceCommit']==subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
assert r['buildNumber']==int(sys.argv[1]) and r['simulator'] is True and r['completedCaseCount']==18
seed=json.load(open('recovery-only-restart-ready.json'));proof=r['processRestart']
assert seed['sourceCommit']==r['sourceCommit'] and seed['buildNumber']==r['buildNumber']
assert seed['pid']==int(sys.argv[2])==proof['firstPid'] and int(sys.argv[3])==proof['secondPid']
assert seed['processNonce']==proof['firstProcess'] and proof['firstProcess']!=proof['secondProcess']
assert all(proof[k] is True for k in ['ownerScoped','readableRecovered','unreadablePreserved','unboundPreserved','cacheSwept','transcriptionJournalSurvived','savedTranscriptPreserved','noRedispatch','deviceExportSnapshot','deletionJournalSurvived','exactDeletionRecovered','audioExportRefusedBeforeAndAfterRelaunch','rejectedExportAbsent','accountErasureJournalSurvived','accountErasureExact']),proof
assert all(proof[k] is False for k in ['audioExportCopyAndSweep','audioExportProtectionVerified','audioExportDualReadbackVerified','audioExportDirectoryProtectionClaimed','audioExportDirectoryTypeAndExcluded']),proof
assert r['actualIndexedDB'] is True and r['simulatedServices'] is True and r['simulatedUploadTransport'] is True, r
assert len(r['passedCases'])==18 and len(set(r['passedCases']))==18 and r['realProviderCalls']==0 and r['nativeSplitting'] is True
PYTHON
