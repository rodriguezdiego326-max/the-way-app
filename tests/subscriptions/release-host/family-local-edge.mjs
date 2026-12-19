// Assemble the release handler for the one-use CLI stack only. No hosted
// project can satisfy the local guard. Never load an Apple adapter or secret.
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(process.argv[2]);
const require=createRequire(import.meta.url);
assert.equal(require('@supabase/supabase-js/package.json').version,'2.57.4');
const checkout=process.argv[3]==='checkout';
if(checkout)assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
let contents=readFileSync(resolve(root,'index.ts'),'utf8')
 .replace('npm:@supabase/supabase-js@2.57.4','@supabase/supabase-js')
 .replaceAll('Deno.env.get','localEnv');
if(checkout){
 assert.equal(contents.split('apple:()=>createAppleServerAdapter({').length,2);
 contents=contents.replace('apple:()=>createAppleServerAdapter({','apple:()=>createAppleServerAdapter(admin,{');
}
const result=await build({stdin:{contents,loader:'ts',resolveDir:root},bundle:true,write:false,
 nodePaths:[resolve('node_modules')],external:['node:buffer'],format:'esm',platform:'browser',
 plugins:[{name:'local-only',setup(b){
  b.onResolve({filter:/^\.\/(deployment-gate|apple-server-adapter)\.ts$/},a=>({path:a.path,namespace:'local'}));
  b.onLoad({filter:/.*/,namespace:'local'},a=>({contents:a.path.includes('deployment')
    ? 'export const releaseEnabled=async(env,db)=>env.projectUrl===localRoot && await db()===true'
    : checkout?readFileSync(new URL('./checkout-local-store.mjs',import.meta.url),'utf8')
    : "export const createAppleServerAdapter=()=>{throw Error('no Apple in fixture')}" }));
 }}]});
const source=result.outputFiles[0].text;
assert.doesNotMatch(source,/Deno\.env|api\.storekit|@apple\/app-store/);
assert.match(source,/billing_check_active_session/);
process.stdout.write(String.raw`
const localRoot=Deno.env.get('SUPABASE_URL');
if(!/^http:\/\/(?:kong|supabase_kong_asklocal[0-9]+):8000$/.test(localRoot))throw Error('local stack required');
const localEnv=key=>['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY'].includes(key)?Deno.env.get(key):
 ({SOLAPATH_NEW_PURCHASES_ENABLED:'${checkout?'true':'false'}',SOLAPATH_ASK_ALLOWANCE_ENABLED:'true',SOLAPATH_APPROVED_ASK_LIMITS:'v1:2:7:11'})[key];
`+source);
