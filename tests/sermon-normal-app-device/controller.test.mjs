import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePrior, validateRequest, selectExisting} from './controller.mjs';
const source = 'a'.repeat(40), id = 'b'.repeat(24);
const request = {sourceCommit: source, existingBuildId: null};
const run = {id, app_id: '6a873baf8b77c8db0eea5054', branch: 'codex/a17-normal-app-recovery-fix',
  workflow: {id: 'solapath-normal-recovery-bootstrap', source: 'file'}, commit: {hash: source}, status: 'building'};
test('an active or terminal accepted run is reused, and a recovery pin cannot request a new run', () => {
  assert.deepEqual(validateRequest(request), request);
  for (const status of ['building','finished','failed']) assert.equal(selectExisting({data:[{...run,status}]},request),id);
  assert.equal(selectExisting({data:[]}, {...request,existingBuildId:id}),id);
  assert.throws(() => selectExisting({data:[run,run]},request));
  assert.throws(() => selectExisting({data:[run],total_pages:2},request));
  assert.throws(() => selectExisting({data:[{...run,commit:{hash:'c'.repeat(40)}}]},request));
  assert.throws(() => selectExisting({data:[run]},{...request,existingBuildId:'d'.repeat(24)}));
  assert.throws(() => validateRequest({...request,signing:true}));
});
test('the exact previous diagnostic must be terminal failed before any unsigned diagnosis', () => {
  const previous = {id:'6b21948150f74aa3957795c0',app_id:run.app_id,branch:'codex/a17-normal-app-recovery-diagnostics',
    commit:{hash:'423f411c0e1e76551408db6ddb211be897501e79'},workflow:{id:'solapath-normal-recovery-simulator-diagnostics'},status:'failed'};
  assert.doesNotThrow(() => validatePrior(previous));
  for (const status of ['queued','building','finished']) assert.throws(() => validatePrior({...previous,status}));
  assert.throws(() => validatePrior({...previous,remote_access_enabled:true}));
});
