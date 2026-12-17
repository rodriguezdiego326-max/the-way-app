import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('isolated build pins Staging, excludes normal services, and rejects missing or unsafe configuration',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'customer-sandbox-'));
  const saved={...process.env};
  t.after(()=>{
    rmSync(dir,{force:true,recursive:true});
    for(const key of ['VITE_SUPABASE_URL','VITE_CUSTOMER_SANDBOX_PUBLIC_KEY','NODE_ENV']){
      if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];
    }
  });
  const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
  const fixture='sb_publishable_offlinefixture0000000';
  const make=(mode,host,key)=>{
    process.env.VITE_SUPABASE_URL=host;
    process.env.VITE_CUSTOMER_SANDBOX_PUBLIC_KEY=key;
    return build({configFile:'vite.customer-sandbox.config.ts',mode,logLevel:'silent',
      build:{outDir:dir,write:false,emptyOutDir:false}});
  };
  for(const args of [['production',origin,fixture],['customer-sandbox','https://example.invalid',fixture],
    ['customer-sandbox',origin,''],['customer-sandbox',origin,'sb_secret_fixtureonly00000000']]){
    await assert.rejects(make(...args),/customer_sandbox_configuration_required/);
  }
  const {output}=await make('customer-sandbox',origin,fixture);
  const html=output.find(x=>x.fileName==='index.html').source;
  const js=output.filter(x=>x.type==='chunk').map(x=>x.code).join('\n');
  assert.ok(html.includes("connect-src "+origin+";"));
  assert.doesNotMatch(html,/crossorigin|fonts\.googleapis|https:\/\/\*|openai\.com/);
  assert.match(js,/apple-customer-sandbox/);
  assert.match(js,/solapath_customer_sandbox_memory/);
  assert.doesNotMatch(js,/apple-subscription-production|apple-staging-family-checkout|apple-subscription-sandbox|solapath_auth_/);
  assert.deepEqual([...new Set(js.match(/https:\/\/[a-z]{20}\.supabase\.co/g))],[origin]);
});
