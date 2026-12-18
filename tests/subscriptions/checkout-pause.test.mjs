// Exercise the assembled Deno entry point in isolation. All provider calls are local fixtures.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';

test('assembled release host pauses only new checkout and preserves every release prerequisite', async t=>{
  const out=mkdtempSync(join(tmpdir(),'solapath-checkout-'));
  t.after(()=>{rmSync(out,{recursive:true,force:true});delete globalThis.__pauseHost;});
  execFileSync(process.execPath,['scripts/assemble-subscription-release-host.mjs',out]);
  const project='https://abcdefghijklmnopqrst.supabase.co';
  const account='71000000-0000-4000-8000-000000000011';
  const session='71000000-0000-4000-8000-000000000012';
  const token='test.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.test';
  const env={
    SUPABASE_URL:project,SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    SOLAPATH_PRODUCTION_BILLING_ENABLED:'true',SOLAPATH_BILLING_RELEASE_APPROVED:'true',
    SOLAPATH_BILLING_EXPECTED_PROJECT_URL:project
  };
  let gate=true, handler, current=true, endDuring='';
  const calls=[];
  globalThis.__pauseHost={
    deno:{env:{get:key=>env[key]},serve:fn=>{handler=fn;}},
    client:{
      auth:{getUser:async value=>({data:{user:value===token?{id:account}:null}})},
      rpc:async (name,args)=>{
        calls.push(name);
        if(name===endDuring)current=false;
        if(name==='billing_check_active_session')return {data:current&&args.p_account===account&&args.p_session===session};
        if(name==='billing_release_enabled')return {data:gate};
        if(name==='billing_resolve_purchaser'&&args.p_account===account)return {data:'family'};
        if(name==='billing_list_family_seats'&&args.p_actor===account)return {data:[]};
        throw Error('Unexpected RPC');
      }
    }
  };
  const b=await build({
    entryPoints:[join(out,'index.ts')],bundle:true,write:false,platform:'node',format:'esm',
    banner:{js:'const Deno=globalThis.__pauseHost.deno;'},
    plugins:[{name:'local-only',setup(builder){
      builder.onResolve({filter:/^npm:@supabase\/supabase-js@|^\.\/apple-server-adapter\.ts$/},
        args=>({path:args.path,namespace:'mock'}));
      builder.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path.startsWith('npm:')
        ? 'export const createClient=()=>globalThis.__pauseHost.client'
        : "export const createAppleServerAdapter=()=>{throw Error('No Apple calls in status test')}"}));
    }}]
  });
  await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
  const request=async(action='status')=>{
    const r=await handler(new Request('https://example.invalid',{method:'POST',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({action})}));
    assert.equal(r.status,200);
    return r.json();
  };
  const paused={status:'available',plan:'family',checkoutEnabled:false};
  const disabled={status:'disabled',checkoutEnabled:false};
  assert.deepEqual(await request(),paused);
  env.SOLAPATH_NEW_PURCHASES_ENABLED='true';
  assert.deepEqual(await request(),{...paused,checkoutEnabled:true});
  for(const value of ['false','TRUE','1','']){
    env.SOLAPATH_NEW_PURCHASES_ENABLED=value;
    assert.deepEqual(await request(),paused);
    assert.deepEqual(await request('family_list'),{status:'ok',result:[]});
  }
  env.SOLAPATH_NEW_PURCHASES_ENABLED='true';
  for(const key of ['SOLAPATH_BILLING_RELEASE_APPROVED','SOLAPATH_PRODUCTION_BILLING_ENABLED','SOLAPATH_BILLING_EXPECTED_PROJECT_URL']){
    const prior=env[key];delete env[key];
    assert.deepEqual(await request(),disabled);
    env[key]=prior;
  }
  gate=false;
  assert.deepEqual(await request(),disabled);
  gate=true;
  assert.deepEqual(await request(),{...paused,checkoutEnabled:true});
  for(const [action,step] of [['status','billing_resolve_purchaser'],['family_list','billing_list_family_seats']]){
    current=true;endDuring=step;
    const response=await handler(new Request('https://example.invalid',{method:'POST',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({action})}));
    assert.equal(response.status,401);
    assert.deepEqual(await response.json(),{status:'unauthorized'});
  }
  assert.ok(calls.every(n=>['billing_check_active_session','billing_release_enabled',
    'billing_resolve_purchaser','billing_list_family_seats'].includes(n)));
});
