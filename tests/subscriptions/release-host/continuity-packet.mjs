import {createHash} from 'node:crypto';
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
// Its data RPC is represented by the supported subset on this export schema.
function closureFiles(){
 const files=assemble()['delete-account'];
 const code=files['index.ts'].replace(/^import \{ createClient \}.*$/m,'')
  .replace('function handle(req: Request)', 'function handle(req: Request, admin:any)')
  .replace(/  const admin = createClient\([\s\S]*?\n  \);/,'')
  .replace('Deno.serve(handle);','');
 assert.ok(!code.includes('Deno.serve')&&!code.includes('createClient')&&!code.includes('SERVICE_ROLE_KEY'));
 assert.ok(code.includes('!await verifyActive')&&code.includes('deletion-v1')&&code.includes('handle(req: Request, admin:any)'));
 const source=read('staging-household-trial.sql');
 assert.equal(createHash('sha256').update(source).digest('hex'),'bbe6c1b1b0ea0ffd3f3bd643cde77e8a969eab87f4102a64add61e348610914c');
 const subset=source.slice(source.indexOf('DELETE FROM public.legacy_events'),source.indexOf('    if pass=1 then raise exception'));
 assert.ok(subset.startsWith('DELETE FROM public.legacy_events')&&subset.trimEnd().endsWith('DELETE FROM public.profiles WHERE id = p_user_id;'));
 return [{name:'continuity-close.ts',content:read('continuity-close.ts')},
  {name:'close-handler.ts',content:code},{name:'verify-active.ts',content:files['verify-active.ts']},
  {name:'closure-subset.ts',content:'export const subset='+JSON.stringify(subset)+';'}];
}
