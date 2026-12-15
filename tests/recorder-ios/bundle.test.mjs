import {test} from 'node:test';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {bundleLegacyRecorder} from './bundle.mjs';

test('actual legacy recorder browser bundle resolves every shipping import before native packaging',async()=>{
  const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const result=await bundleLegacyRecorder({source,outfile:resolve('out/legacy-preflight/main.js'),write:false});
  assert.equal(result.outputFiles.length,1);
  assert.ok(Object.hasOwn(result.metafile.inputs,'src/lib/transcriptionRecovery.ts'));
  assert.ok(Object.hasOwn(result.metafile.inputs,'tests/recorder-ios/backend.mjs'));
  assert.ok(result.outputFiles[0].text.includes(source));
  assert.ok(!result.outputFiles[0].text.includes('supabase.co'));
});
