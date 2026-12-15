#!/bin/bash
set -euo pipefail
set +x
umask 077
repo=rodriguezdiego326-max/the-way-app
pin=tests/sermon-normal-app-delivery/native-qualification.json
read -r run job source < <(python3 -B - "$pin" <<'PY'
import json, re, sys
with open(sys.argv[1]) as f:
    pin = json.load(f)
assert set(pin) == {'runId', 'jobId', 'sourceCommit'}
assert type(pin['runId']) is int and type(pin['jobId']) is int
assert re.fullmatch(r'[a-f0-9]{40}', pin['sourceCommit'])
print(pin['runId'], pin['jobId'], pin['sourceCommit'])
PY
)
test "$GITHUB_REPOSITORY" = "$repo"
test "$GITHUB_RUN_ATTEMPT" = 1
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
# There is one pre-existing Mac run. Watch it without dispatch or retry.
gh run watch "$run" --repo "$repo" --interval 25 --exit-status
gh api "repos/$repo/actions/runs/$run" > "$private/run.json"
gh api "repos/$repo/actions/runs/$run/jobs" > "$private/jobs.json"
gh api "repos/$repo/actions/runs/$run/artifacts" > "$private/artifacts.json"
read -r artifact zip_sha < <(python3 -B - "$private" "$run" "$job" "$source" <<'PY'
import json, re, sys
from pathlib import Path
root, run, job, source = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
workflow = json.loads((root / 'run.json').read_text())
assert workflow['head_sha'] == source and workflow['id'] == run and workflow['run_attempt'] == 1
assert workflow['status'] == 'completed' and workflow['conclusion'] == 'success'
assert workflow['head_branch'] == 'codex/a17-normal-app-recovery-device'
jobs = json.loads((root / 'jobs.json').read_text())
assert jobs['total_count'] == 1
actual, = jobs['jobs']
assert actual['id'] == job and actual['head_sha'] == source and actual['conclusion'] == 'success'
assert actual['name'] == 'native' and actual['status'] == 'completed'
archive, = json.loads((root / 'artifacts.json').read_text())['artifacts']
assert archive['name'] == f'normal-recovery-simulator-{run}' and archive['expired'] is False
assert archive['workflow_run']['id'] == run and archive['workflow_run']['head_sha'] == source
assert re.fullmatch(r'sha256:[a-f0-9]{64}', archive['digest'])
print(archive['id'], archive['digest'].removeprefix('sha256:'))
PY
)
gh api "repos/$repo/actions/artifacts/$artifact/zip" > "$private/receipt.zip"
mkdir -p out/normal-app-control
python3 -B - "$private/receipt.zip" "$zip_sha" "$source" "$run" <<'PY'
import hashlib, json, sys, zipfile
from pathlib import Path
zip_path, zip_sha, source, run = Path(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4])
assert zip_path.stat().st_size < 1000000
assert hashlib.sha256(zip_path.read_bytes()).hexdigest() == zip_sha
with zipfile.ZipFile(zip_path) as archive:
    assert archive.namelist() == ['normal-recovery-simulator.json']
    assert archive.getinfo('normal-recovery-simulator.json').file_size < 300000
    receipt = json.loads(archive.read('normal-recovery-simulator.json'))
assert receipt['status'] == 'PASS' and receipt['manifest']['sourceCommit'] == source
assert receipt['manifest']['bundleId'] == 'com.rfgforge.solapath.staging'
assert receipt['manifest']['hostname'] == 'normal-recovery-' + source[:12] + '.localhost'
assert receipt['first']['detail'] == 'normal_routes_and_saved_transcript'
assert receipt['second']['detail'] == 'normal_routes_transcript_reopen_and_capture_adoption'
assert receipt['first']['pid'] != receipt['second']['pid'] and receipt['first']['nonce'] != receipt['second']['nonce']
for record in (receipt['first'], receipt['second']):
    assert record['sourcePrefix'] == source[:12] and record['simulator'] is True and record['physicalQualified'] is False
assert receipt['realProviderCalls'] == 0 and receipt['signed'] is False and receipt['physicalQualified'] is False
result = {'status': 'EXACT_UNSIGNED_NORMAL_RECOVERY_VERIFIED', 'sourceCommit': source, 'runId': run, 'artifactZipSha256': zip_sha}
Path('out/normal-app-control/qualification.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
PY
