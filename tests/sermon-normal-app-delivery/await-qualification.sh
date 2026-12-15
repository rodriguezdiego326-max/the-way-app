#!/bin/bash
set -euo pipefail
set +x
umask 077
repo=rodriguezdiego326-max/the-way-app
pin=tests/sermon-normal-app-delivery/native-qualification.json
read -r run job source workflow_sha artifact zip_sha receipt_sha < <(python3 -B - "$pin" <<'PIN'
import json, re, sys
with open(sys.argv[1]) as f:
    pin = json.load(f)
numbers = ('runId', 'jobId', 'artifactId')
commits = ('sourceCommit', 'workflowCommit')
digests = ('artifactZipSha256', 'simulatorReceiptSha256')
assert set(pin) == set(numbers + commits + digests)
assert all(type(pin[key]) is int and pin[key] > 0 for key in numbers)
assert all(re.fullmatch(r'[a-f0-9]{40}', pin[key]) for key in commits)
assert all(re.fullmatch(r'[a-f0-9]{64}', pin[key]) for key in digests)
print(pin['runId'], pin['jobId'], *[pin[key] for key in commits], pin['artifactId'], *[pin[key] for key in digests])
PIN
)
test "$GITHUB_REPOSITORY" = "$repo"
test "$GITHUB_RUN_ATTEMPT" = 1
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
# Verify the completed retry and pinned archive without dispatching any run.
gh api "repos/$repo/actions/runs/$run" > "$private/run.json"
gh api "repos/$repo/actions/runs/$run/jobs" > "$private/jobs.json"
gh api "repos/$repo/actions/runs/$run/artifacts" > "$private/artifacts.json"
python3 -B - "$private" "$run" "$job" "$workflow_sha" "$artifact" "$zip_sha" <<'CATALOG'
import json, sys
from pathlib import Path
root, run, job, workflow_sha, artifact, zip_sha = (
    Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], int(sys.argv[5]), sys.argv[6]
)
workflow = json.loads((root / 'run.json').read_text())
assert workflow['head_sha'] == workflow_sha and workflow['id'] == run and workflow['run_attempt'] == 1
assert workflow['status'] == 'completed' and workflow['conclusion'] == 'success'
assert workflow['head_branch'] == 'codex/a17-normal-app-file-inspection-github'
jobs = json.loads((root / 'jobs.json').read_text())
assert jobs['total_count'] == 1
actual, = jobs['jobs']
assert actual['id'] == job and actual['head_sha'] == workflow_sha and actual['conclusion'] == 'success'
assert actual['name'] == 'native' and actual['status'] == 'completed'
catalog = json.loads((root / 'artifacts.json').read_text())
assert catalog['total_count'] == len(catalog['artifacts']) and catalog['total_count'] <= 1
if catalog['artifacts']:
    archive, = catalog['artifacts']
    assert archive['id'] == artifact and archive['name'] == f'solapath-unsigned-file-inspection-{run}'
    assert archive['digest'] == 'sha256:' + zip_sha
    assert archive['workflow_run']['id'] == run and archive['workflow_run']['head_sha'] == workflow_sha
CATALOG
# Retain the exact authenticated bytes past the Actions artifact expiry.
receipt_archive="tests/sermon-normal-app-delivery/evidence/normal-recovery-$run.zip"
mkdir -p out/normal-app-control
python3 -B - "$receipt_archive" "$zip_sha" "$receipt_sha" "$source" "$run" <<'PY'
import hashlib, json, sys, zipfile
from pathlib import Path
zip_path, zip_sha, receipt_sha, source, run = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5])
assert zip_path.stat().st_size < 1000000
assert hashlib.sha256(zip_path.read_bytes()).hexdigest() == zip_sha
with zipfile.ZipFile(zip_path) as archive:
    expected = {'normal-recovery-manifest.json', 'normal-recovery-simulator.json'}
    assert set(archive.namelist()) == expected and len(archive.namelist()) == len(expected)
    assert all(archive.getinfo(name).file_size < 300000 for name in expected)
    receipt_bytes = archive.read('normal-recovery-simulator.json')
    assert hashlib.sha256(receipt_bytes).hexdigest() == receipt_sha
    receipt = json.loads(receipt_bytes)
    assert receipt['manifest'] == json.loads(archive.read('normal-recovery-manifest.json'))
assert receipt['status'] == 'PASS' and receipt['manifest']['sourceCommit'] == source
assert receipt['manifest']['bundleId'] == 'com.rfgforge.solapath.staging'
assert receipt['manifest']['hostname'] == 'normal-recovery-' + source[:12] + '.localhost'
assert receipt['first']['detail'] == 'normal_routes_and_saved_transcript'
assert receipt['second']['detail'] == 'normal_routes_transcript_reopen_and_capture_adoption'
assert receipt['first']['pid'] != receipt['second']['pid'] and receipt['first']['nonce'] != receipt['second']['nonce']
for record in (receipt['first'], receipt['second']):
    assert record['sourcePrefix'] == source[:12] and record['simulator'] is True and record['physicalQualified'] is False
assert receipt['realProviderCalls'] == 0 and receipt['signed'] is False and receipt['physicalQualified'] is False
assert receipt['ownerOnlyDelivery'] is False
result = {'status': 'EXACT_UNSIGNED_NORMAL_RECOVERY_VERIFIED', 'sourceCommit': source, 'runId': run, 'artifactZipSha256': zip_sha, 'simulatorReceiptSha256': receipt_sha}
Path('out/normal-app-control/qualification.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
PY
