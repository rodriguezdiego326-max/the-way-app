import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {POLICY,worstCaseMicros,validateScope,validatePayload,createBoundedProviderTransport} from './provider-qualification-budget.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=1000000;
const scope=()=>({project:POLICY.project,runId:id(1),approved:true,commercialRightsEnabled:true,startedAt:now-1,expiresAt:now+POLICY.maxWindowMs-1,subjects:[id(2),id(3)],maxCalls:8,budgetMicros:250000});
const body=(over={})=>JSON.stringify({model:POLICY.model,temperature:.3,max_completion_tokens:2000,reasoning_effort:'none',messages:[{role:'system',content:'Synthetic system'},{role:'user',content:'Synthetic question'}],response_format:{type:'json_object'},...over});
const request=(n=10,over={})=>({account:id(2),session:id(4),attemptId:id(n),url:POLICY.endpoint,method:'POST',body:body(),...over});
function fixture(options={}){
 const events=[],seen=new Set(),s=scope();let time=now;
 const deps={scope:s,clock:()=>time,sha256:x=>createHash('sha256').update(x).digest('hex'),checkFixture:async x=>{events.push(['fixture',x]);return true},claim:async x=>{events.push(['claim',x]);if(seen.size>=s.maxCalls||seen.has(x.attemptId))return false;seen.add(x.attemptId);return true},send:async x=>{events.push(['send',x]);return 'synthetic'},...options};
 return {events,transport:createBoundedProviderTransport(deps),setTime:v=>time=v,seen};
}
const denied=/provider_qualification_denied/;
test('worst-case configured limit fits $0.25 and invalid values reject',()=>{
 assert.equal(worstCaseMicros(8,64000,2000),116039);assert.ok(worstCaseMicros(8,64000,2000)<POLICY.budgetMicros);
 for(const invalid of [[9,64000,2000],[8,64001,2000],[8,64000,2001],[0,1,1],[1,1,NaN]])assert.throws(()=>worstCaseMicros(...invalid),denied);
});
test('scope refuses wrong project, unapproved, disabled rights, stale, huge or duplicate fixtures',()=>{
 for(const patch of [{project:'https://example.com'},{approved:false},{commercialRightsEnabled:false},{expiresAt:now-1},{expiresAt:now+POLICY.maxWindowMs+1},{startedAt:now+1},{subjects:[id(2),id(2)]},{maxCalls:9},{budgetMicros:1000000},{untrusted:true}])assert.throws(()=>validateScope({...scope(),...patch},now),denied);
});
test('request payload allows only exact model, token ceiling, two string messages and JSON response',()=>{
 assert.equal(validatePayload(body()).output,2000);
 for(const patch of [{model:'another'},{max_completion_tokens:2001},{max_completion_tokens:'100'},{messages:[{role:'user',content:'hello'}]},{tools:[]},{reasoning_effort:'high'},{response_format:{type:'text'}},{temperature:2}])assert.throws(()=>validatePayload(body(patch)),denied);
 assert.throws(()=>validatePayload(body({messages:[{role:'system',content:'a'},{role:'user',content:'é'.repeat(33000)}]})),denied);
});
test('valid request checks fixture twice, claims once before only exact endpoint send',async()=>{
 let f=fixture();assert.equal(await f.transport(request()),'synthetic');
 assert.deepEqual(f.events.map(x=>x[0]),['fixture','claim','fixture','send']);
 assert.equal(f.events[3][1].redirect,'error');assert.equal(f.events[3][1].credentials,'omit');
 assert.match(f.events[1][1].bodySha256,/^[a-f0-9]{64}$/);
});
test('foreign account, invalid session, wrong endpoint or method never reach claim',async()=>{
 const f=fixture();for(const patch of [{account:id(80)},{session:'fake'},{url:POLICY.endpoint+'?x=1'},{method:'GET'}])await assert.rejects(f.transport(request(10,patch)),denied);
 assert.equal(f.events.length,0);
});
test('lost consent before send consumes slot without egress',async()=>{
 let n=0;const f=fixture({checkFixture:async()=>++n===1});await assert.rejects(f.transport(request()),denied);assert.equal(f.seen.size,1);assert.equal(f.events.filter(x=>x[0]==='send').length,0);
});
test('claim false or ambiguous failure is fail closed',async()=>{
 for(const claim of [async()=>false,async()=>({ok:true}),async()=>{throw Error('unknown')}]){const f=fixture({claim});await assert.rejects(f.transport(request()));assert.equal(f.events.filter(x=>x[0]==='send').length,0)}
});
test('concurrent fake atomic ledger permits only eight calls and refuses replay',async()=>{
 const f=fixture();const all=await Promise.allSettled(Array.from({length:12},(_,i)=>f.transport(request(10+i))));
 assert.equal(all.filter(x=>x.status==='fulfilled').length,8);assert.equal(f.events.filter(x=>x[0]==='send').length,8);await assert.rejects(f.transport(request(10)),denied);
});
test('provider timeout consumes claim, no automatic retry',async()=>{
 let n=0;const f=fixture({send:async()=>{n++;throw Error('timeout')}});await assert.rejects(f.transport(request()),/timeout/);await assert.rejects(f.transport(request()),denied);assert.equal(n,1);
});
test('expires while fixture check is in flight, no claim or send',async()=>{
 let f=fixture({checkFixture:async()=>{f.setTime(now+POLICY.maxWindowMs);return true}});await assert.rejects(f.transport(request()),denied);assert.equal(f.seen.size,0);
});
