// Shared legacy fixture bundler: no native packaging, signing or network.
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
export async function bundleLegacyRecorder({source,outfile,write=true}) {
  assert.match(source,/^[a-f0-9]{40}$/);
  const backend=resolve('tests/recorder-ios/backend.mjs');
  const result=await build({entryPoints:['tests/recorder-ios/main.mjs'],bundle:true,platform:'browser',
    inject:['tests/recorder-ios/store.mjs'],target:'safari15',outfile,write,tsconfig:'tsconfig.app.json',metafile:true,
    alias:{'@/lib/supabase':backend,'@/lib/sermonRecordingStore':backend},
    define:{__SOURCE__:JSON.stringify(source),'import.meta.env.VITE_SUPABASE_URL':'"https://recorder.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'}});
  const inputs=Object.keys(result.metafile.inputs);
  for(const file of ['sermonTranscription','sermonRecorderNative','watchAudioCleanup','transcriptionCleanupQueue','transcriptionCleanupRetry','transcriptionTempCleanup'])
    assert.ok(inputs.includes('src/lib/'+file+'.ts'));
  assert.ok(!inputs.some(i=>i.includes('supabase') || i.includes('sermonRecordingStore')));
  const bytes=write ? readFileSync(outfile,'utf8') : result.outputFiles[0].text;
  assert.ok(!bytes.includes('supabase.co'));
  return result;
}
