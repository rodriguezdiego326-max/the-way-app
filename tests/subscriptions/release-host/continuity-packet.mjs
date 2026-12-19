import {createHash} from 'node:crypto';
import {compile} from './continuity-deletion.mjs';
import assert from 'node:assert/strict';
import {assemble} from '../staging-deletion/build.mjs';
// Generates a fixed Staging V2 test bundle. No deploy or network side effects.
import { readFileSync } from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const wrap=s=>s.replace("import { supabase } from '@/lib/supabase';","").replaceAll("@/lib/dataExportSanitizer","./dataExportSanitizer.ts").replaceAll("@/lib/dataExportPersonal","./dataExportPersonal.ts").replace("import { collectPushExport } from '@/lib/dataExportPush';",`export function app(supabase:any){
 const collectPushExport=async(..._args:unknown[]):Promise<never>=>{throw Error('push outside scope')};`).replace(/^export (class|async function)/gm,"$1")+"\nreturn {exportUserData};\n}\n";
export function packet({sha,branch,run,expires}){
 if(!/^[a-f0-9]{40}$/.test(sha)||!/^codex\/staging-continuity-run-363(-[0-9]+)?$/.test(branch)||
    typeof run!=='string'||!/^\d+$/.test(run)||!Number.isSafeInteger(expires))throw Error('Invalid run binding');
 const app=wrap(read('../../../src/lib/dataExport.ts'));
 if(app.includes('@/')||!app.includes('export function app('))throw Error('Check export adapter');
 const memory=name=>read('../../../supabase/functions/memory-retrieval/'+name);
 const retrieve=memory('index.ts')
  .replace('import "jsr:@supabase/functions-js/edge-runtime.d.ts";','')
  .replace('Deno.serve(async (req: Request) => {','export async function retrieve(req: Request, observe: any) {')
  .replace('async function isMemoryEnabledForUser(', 'async function isMemoryEnabledForUser(observe:any,')
  .replaceAll('await isMemoryEnabledForUser(', 'await isMemoryEnabledForUser(observe,')
  .replaceAll('await fetch(','await observe(')
  .replace(/^\}\);$/m,'}');
 if(!retrieve.includes('export async function retrieve(')||retrieve.includes('Deno.serve')||
   retrieve.includes('fetch(')||retrieve.includes('SERVICE_ROLE')||retrieve.split('await observe(').length!==4)
   throw Error('Recheck retrieval adapter');
 return [
  {name:'retrieve.ts',content:retrieve},
  {name:'prayerTopic.ts',content:memory('prayerTopic.ts')},
  ...closureFiles(),
  ...askFiles(),
  {name:'continuity-populated.ts',content:read('continuity-populated.ts')},
  {name:'continuity-memory.ts',content:read('continuity-memory.ts')},
  {name:'index.ts',content:read('continuity-gateway.ts.template')},
  {name:'binding.ts',content:'export const binding='+JSON.stringify({sha,branch,run,expires})+';'},
  {name:'continuity-exercise.ts',content:read('continuity-exercise.ts')},
  {name:'app.ts',content:app},
  ...['dataExportPersonal.ts','dataExportSanitizer.ts'].map(name=>({name,content:read('../../../src/lib/'+name)}))
 ];
}

// Use the candidate handler with only the Staging fixture client injected.
// The PostgreSQL block is compiled offline from the pinned migration.
function closureFiles(){
 const files=assemble()['delete-account'];
 const code=files['index.ts'].replace(/^import \{ createClient \}.*$/m,'')
  .replace('function handle(req: Request)', 'function handle(req: Request, admin:any)')
  .replace(/  const admin = createClient\([\s\S]*?\n  \);/,'')
  .replace('Deno.serve(handle);','');
 assert.ok(!code.includes('Deno.serve')&&!code.includes('createClient')&&!code.includes('SERVICE_ROLE_KEY'));
 assert.ok(code.includes('!await verifyActive')&&code.includes('deletion-v1')&&code.includes('handle(req: Request, admin:any)'));
 return [{name:'continuity-close.ts',content:read('continuity-close.ts')},
  {name:'close-handler.ts',content:code},{name:'verify-active.ts',content:files['verify-active.ts']},
  {name:'closure-block.ts',content:'export const block='+JSON.stringify(compile())+';'}];
}

// Scope the candidate to the transaction adapter, with no network fallback.
function askFiles(){
 const readAsk=(name,hash)=>{
  const code=read('../../../supabase/functions/the-way-intelligence/'+name);
  assert.equal(createHash('sha256').update(code).digest('hex'),hash,'review '+name);
  assert.doesNotMatch(code,/globalThis|XMLHttpRequest|WebSocket|import\(/);
  return code;
 };
 const source=readAsk('index.ts','437f38c2cf78d77145b287ad2f766556a5b079d3a563d853371e81910f1f9ebc');
 const lines=source.split('\n');
 const imports=lines.slice(1,4).join('\n');
 const body=lines.slice(4).join('\n').trimEnd()
  .replace('Deno.serve(async (req: Request) => {','return async (req: Request) => {')
  .replace(/\}\);$/,'}');
 assert.ok(!body.includes('Deno.serve')&&body.includes('return async (req: Request) => {'));
 const wrapper=`
export function askFixture(fetch:any){
 const env:Record<string,string>={
  SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',
  AI_PROVIDER:'openai',AI_RETRY_COUNT:'0',OPENAI_API_KEY:'local-test-only'
 };
 const Deno={env:{get:(name:string)=>env[name]}};
 const console={warn:()=>{},error:()=>{},log:()=>{}};
`;
 return [
  {name:'ask-handler.ts',content:imports+wrapper+body+'\n}\n'},
  {name:'continuity-ask.ts',content:read('continuity-ask.ts')},
  ...Object.entries({
   'commercialSourceGate.ts':'fc69da57da04cca0ebddf4e0e49641e6168c13300710dc1e775c1aec89d61fd3',
   'askContext.ts':'ca49766329ce610c3fa5769b307e3d478bba2a6a93a8cdd786bb1332a48593d6',
   'subscriptionGate.ts':'d055f9fa4d01d687e8cfdd9dad7af3fc2a110a91f268f55025e9641e1a8b4c0d'
  }).map(([name,digest])=>({name,content:readAsk(name,digest)}))
 ];
}
