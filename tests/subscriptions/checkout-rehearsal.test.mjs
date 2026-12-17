import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {assemble} from './release-host/checkout-rehearsal.mjs';

const plans={active:'family',expired:'free',before_refund:'family',after_refund:'free',repurchased:'family',renewed:'family'};
const challengeHash=createHash('sha256').update('offline').digest('hex');
const config={plans,challengeHash,expires:Date.now()+600000};
test('bounded rehearsal uses the matched client and host, with fresh fixtures per request',async t=>{
  let handler,origin='https://axlfbhiedcrefyffmfvs.supabase.co';
  const source=await assemble(config);
  globalThis.Deno={serve:fn=>{handler=fn},env:{get:key=>{assert.equal(key,'SUPABASE_URL');return origin}}};
  t.after(()=>{delete globalThis.Deno});
  await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const invoke=(code='offline',method='POST')=>handler(new Request('https://fixture.invalid',{method,headers:{'x-rehearsal':code}}));
  assert.equal((await invoke('')).status,403);
  assert.equal((await invoke('offline','GET')).status,405);
  const [a,b]=await Promise.all([invoke(),invoke()]);
  assert.equal(a.status,200);
  const report=await a.json();
  assert.deepEqual(report,await b.json());
  assert.equal(new Set(report.checks).size,26);
  assert.equal(report.purchases,0);
  assert.equal(report.acks,2);
  assert.equal(report.finishes,2);
  origin='https://abcdefghijklmnopqrst.supabase.co';
  assert.equal((await invoke()).status,410);
  origin='https://axlfbhiedcrefyffmfvs.supabase.co';
  t.mock.timers.enable({apis:['Date'],now:config.expires});
  assert.equal((await invoke()).status,410);
});
test('rehearsal assembly rejects incomplete history, unbounded windows and invalid challenge',async()=>{
  for(const override of [{plans:{}},{expires:0},{expires:Date.now()+3600000},{challengeHash:''}]){
    await assert.rejects(assemble({...config,...override}));
  }
});
