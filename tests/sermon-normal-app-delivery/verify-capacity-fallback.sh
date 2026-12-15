#!/bin/bash
set -euo pipefail
set +x
umask 077
repo=rodriguezdiego326-max/the-way-app
test "$GITHUB_REPOSITORY" = "$repo"
test "$GITHUB_RUN_ATTEMPT" = 1
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
native=49610368196
prior=49613203724
for run in "$native" "$prior" 49613895670 49614144495; do
  gh api "repos/$repo/actions/runs/$run" > "$private/$run-run.json"
  gh api "repos/$repo/actions/runs/$run/jobs" > "$private/$run-jobs.json"
  gh api "repos/$repo/actions/runs/$run/artifacts" > "$private/$run-artifacts.json"
done
mkdir -p out/normal-app-control
python3 -B - "$private" <<'PY'
import json, sys
from pathlib import Path
root = Path(sys.argv[1])
source = 'bb4c0ab72f42129a94c48c564a7206ec4181f566'
checks = [(49610368196, 152777699751, source, 'cancelled', None),
          (49613203724, 152787894148, '3cd726bacedf7234cd1cc883e1ab5d4246cf0068', 'failure',
           'Verify exact pre-existing macOS qualification run and receipt'),
          (49613895670, 152790379454, '08be58b5f76de9f124c6b75ce01142fc6a563969', 'failure',
           'Verify the earlier Mac job and signing controller both stopped')]
for run_id, job_id, sha, job_conclusion, failed_step in checks:
    run = json.loads((root / f'{run_id}-run.json').read_text())
    assert run['id'] == run_id and run['head_sha'] == sha and run['run_attempt'] == 1
    assert run['status'] == 'completed' and run['conclusion'] == 'failure'
    jobs = json.loads((root / f'{run_id}-jobs.json').read_text())
    job, = jobs['jobs']
    assert job['id'] == job_id and job['run_id'] == run_id and job['conclusion'] == job_conclusion
    if failed_step is None:
        assert not job['steps'], 'The earlier Mac job had already started'
    else:
        steps = {x['name']: x['conclusion'] for x in job['steps']}
        assert steps[failed_step] == 'failure'
        assert steps['Track a single reviewed Codemagic build for the existing Staging owner'] == 'skipped'
    archive = json.loads((root / f'{run_id}-artifacts.json').read_text())
    assert archive['total_count'] == 0 and not archive['artifacts']
run_id = 49614144495
prior = json.loads((root / f'{run_id}-run.json').read_text())
assert prior['id'] == run_id and prior['head_sha'] == '51997aeedf823a0adff91b6e01355ce367f826df'
assert prior['run_attempt'] == 1 and prior['status'] == 'completed' and prior['conclusion'] == 'failure'
job, = json.loads((root / f'{run_id}-jobs.json').read_text())['jobs']
assert job['id'] == 152791286341 and job['run_id'] == run_id and job['conclusion'] == 'failure'
steps = {x['name']: x['conclusion'] for x in job['steps']}
assert steps['Track a single reviewed Codemagic build for the existing Staging owner'] == 'failure'
artifact, = json.loads((root / f'{run_id}-artifacts.json').read_text())['artifacts']
assert artifact['id'] == 16915686725 and artifact['digest'] == 'sha256:6dadd9444081dd0de271213983e39ea038bf962d65173ff1d022060d0fd1bc71'
result = {'stoppedSigningControllerId': run_id, 'status': 'CAPACITY_FALLBACK_VERIFIED', 'sourceCommit': source, 'nativeRunId': 49610368196,
          'stoppedControllerIds': [49613203724, 49613895670], 'nativeQualificationRequiredBeforeSigning': True}
Path('out/normal-app-control/qualification.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
PY
