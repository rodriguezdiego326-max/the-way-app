// Emit only a local test entrypoint. Keep the runtime, Auth and REST real.
// Intercept the single provider URL before networking. No real provider key.
import {bundleHandler} from './ask-session-checks.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {testRight} from './ask-citation-fixture.mjs';
const source=(await bundleHandler(false,[{name:'local-boundary',setup(ctx){
 ctx.onLoad({filter:/commercialSourceGate\.ts$/},({path})=>{
  const raw=readFileSync(path,'utf8');
  assert.equal(raw.split('Object.freeze([])').length,2);
  return {loader:'ts',contents:raw.replace('Object.freeze([])','Object.freeze('+JSON.stringify([testRight])+')')};
 });
 ctx.initialOptions.define={Deno:'localRuntime',fetch:'localRequest'};
}}])).outputFiles[0].text;
assert.doesNotMatch(source,/\b(fetch|Deno|XMLHttpRequest|WebSocket|globalThis)\b/);
process.stdout.write(`
const root=Deno.env.get('SUPABASE_URL');
if(!/^http:\\/\\/(?:kong|supabase_kong_asklocal[0-9]+):8000$/.test(root))throw Error('local stack required');
const localRuntime={
 serve:(fn)=>Deno.serve(fn),
 env:{get:key=>({
  SUPABASE_URL:root,SUPABASE_ANON_KEY:Deno.env.get('SUPABASE_ANON_KEY'),
  SUPABASE_SERVICE_ROLE_KEY:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',
  AI_PROVIDER:'openai',OPENAI_API_KEY:'offline-fixture',AI_RETRY_COUNT:'0'
 })[key]}
};
async function localRequest(url,opts={}){
 if(url==='https://api.openai.com/v1/chat/completions'){
  if(opts.body.includes('excluded-marker'))throw Error('unexpected private metadata');
  // In these two cases a real local retrieval result must reach this stub
  // once, then disappear after the owner archives the matching conversation.
  const prompt=JSON.parse(opts.body).messages[1].content;
  if(prompt.includes('faro azul') || prompt.includes('green lighthouse')){
   const matches=prompt.includes('prior-private-marker');
   if(matches!==prompt.includes('faro azul') || prompt.includes('other-private-marker') ||
      prompt.includes('Previous conversation: ¿De qué hablamos sobre el faro azul?') ||
      prompt.includes('Previous conversation: What did we discuss about the green lighthouse?') ||
      /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i.test(prompt))
    throw Error('unexpected private context');
  }
  return Response.json({choices:[{message:{content:JSON.stringify({answer_summary:'A local fixture response.'})}}]});
 }
 const target=new URL(url);
 if(target.origin!==root||!['/auth/v1/user','/rest/v1/profiles','/rest/v1/rate_limit_buckets',
  '/rest/v1/rpc/billing_check_active_session','/rest/v1/rpc/billing_reserve_session_ask','/rest/v1/ai_usage_log','/rest/v1/audit_trail',
  '/rest/v1/library_authors','/rest/v1/library_sources','/rest/v1/source_chunks'].includes(target.pathname))
  throw Error('unexpected local route');
 return fetch(target,{...opts,redirect:'error'});
}
`+source);
