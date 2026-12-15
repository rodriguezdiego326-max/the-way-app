import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const required=['src/screens/SermonRecordingDetailScreen.tsx','src/screens/SermonTranscriptScreen.tsx','src/hooks/useSermonTranscription.ts','src/hooks/useSermonInsights.ts','src/lib/sermonTranscription.ts','src/lib/sermonRecorderNative.ts','src/lib/sermonRecordingStore.ts','src/lib/sermonCaptureRecovery.ts','src/lib/sermonDeletion.ts','src/lib/originalAudioExport.ts','src/lib/sermonAccountErasure.ts','src/lib/transcriptionCleanupRetry.ts','src/lib/transcriptionTempCleanup.ts','src/lib/transcriptionCleanupQueue.ts','src/lib/transcriptionRecovery.ts','src/lib/transcriptionRecoveryJournal.ts','src/components/sermon/SermonPlaybackPanel.tsx','src/lib/i18n.tsx'];
export async function bundle(dir,source,number){
 const here='tests/sermon-screen-device/';mkdirSync(dir,{recursive:true});
 const result=await build({entryPoints:['tests/sermon-integrated-physical/main.mjs'],bundle:true,format:'esm',platform:'browser',target:'safari15',outfile:dir+'/main.js',metafile:true,tsconfig:'tsconfig.app.json',
  alias:{'@capacitor/share':resolve(here+'share-boundary.mjs'),'@/lib/supabase':resolve(here+'service-boundary.mjs'),'@/lib/sermonRecorderNative':resolve(here+'native-boundary.mjs'),'@/screens/SermonInsightsScreen':resolve(here+'excluded-screens.mjs'),'@/screens/SermonStudyScreen':resolve(here+'excluded-screens.mjs')},
  inject:[here+'storage-isolation.mjs',here+'clipboard-boundary.mjs'],
  define:{__SOURCE__:JSON.stringify(source),__BUILD__:String(number),'process.env.NODE_ENV':'"production"','import.meta.env.VITE_SUPABASE_URL':'"https://recorder.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'}});
 for(const path of required)assert.ok(Object.hasOwn(result.metafile.inputs,path),'Missing actual shipping module '+path);
 assert.ok(!Object.keys(result.metafile.inputs).some(x=>/fake-indexeddb|jsdom|node:|@supabase/.test(x)));
 const bytes=readFileSync(dir+'/main.js','utf8');assert.doesNotMatch(bytes,/supabase[.]co|api[.]openai[.]com|OPENAI_API_KEY|sk-proj-|service_role_key/);
 execFileSync(resolve('node_modules/.bin/tailwindcss'),['-i','src/index.css','-o',dir+'/screen.css','--minify'],{stdio:'pipe'});
 writeFileSync(dir+'/screen.css',readFileSync(dir+'/screen.css','utf8')+'\n.qualification{padding:calc(env(safe-area-inset-top) + 1rem) 1.5rem 1.5rem;border-bottom:1px solid #efc884;background:#10262c;color:#f8f3e8;font:16px/1.5 system-ui}.qualification h1{font-size:1.8rem;margin:.7rem 0}.qualification p{margin:.7rem 0}.qualification button{padding:1rem;border-radius:.7rem;background:#efc884;color:#10262c;font-weight:bold}.qualification button[hidden]{display:none}');
 copyFileSync('tests/sermon-integrated-physical/index.html',dir+'/index.html');
 writeFileSync(dir+'/screen.css',readFileSync(dir+'/screen.css','utf8')+'\n#evidence{white-space:pre-wrap;overflow-wrap:anywhere;font-size:.8rem}');
 const hashes=Object.fromEntries(required.map(file=>[file,createHash('sha256').update(readFileSync(file)).digest('hex')]));
 return{qualificationScope:'INTEGRATED_GENERATED_PHYSICAL_FIXTURE',signingEligible:false,physicalQualified:false,cases:18,simulatorProcessRestart:false,shippingModuleHashes:hashes,serviceBoundary:'in-process synthetic responses',nativeTransport:'intercepted URLSession upload tasks; no network',actualIndexedDB:true};
}
