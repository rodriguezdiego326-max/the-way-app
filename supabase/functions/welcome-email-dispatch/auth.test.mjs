import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorized,handle} from './auth.mjs';
const key='sb_secret_synthetic_key_for_tests';
const env=JSON.stringify({default:key});
for(const [name,headers,config,expected] of [
['valid',{'apikey':key},env,true],
['named key',{'apikey':key},JSON.stringify({automation:key}),true],
['missing',{},env,false],
['wrong',{'apikey':'sb_secret_wrong'},env,false],
['publishable',{'apikey':'sb_publishable_test'},env,false],
['JWT',{'Authorization':'Bearer eyJfake'},env,false],
['secret in wrong header',{'Authorization':'Bearer '+key},env,false],
['missing config',{'apikey':key},undefined,false],
['malformed config',{'apikey':key},'{',false],
['array config',{'apikey':key},JSON.stringify([key]),false],
['null config',{'apikey':key},'null',false],
['unicode input',{'apikey':'sb_secret_é'},env,false]
]) test(name,()=>assert.equal(authorized(new Headers(headers),config),expected));
test('denied request never reads Gmail secret or checks SMTP',async()=>{
let checks=0;let secretReads=0;
const r=await handle(new Request('https://example.test',{method:'POST'}),n=>{if(n==='WELCOME_GMAIL_APP_PASSWORD')secretReads++;return env},async()=>{checks++;return{ok:true}});
assert.equal(r.status,403);assert.equal(checks,0);assert.equal(secretReads,0);
});
test('valid request runs check once',async()=>{
let checks=0;
const r=await handle(new Request('https://example.test',{method:'POST',headers:{apikey:key}}),n=>n==='SUPABASE_SECRET_KEYS'?env:'synthetic',async()=>{checks++;return{ok:true,sent:0}});
assert.equal(r.status,200);assert.equal(checks,1);assert.equal((await r.json()).sent,0);
});
test('GET refused before secret access',async()=>{
const r=await handle(new Request('https://example.test'),()=>{throw Error('must not read')},()=>{throw Error('must not connect')});assert.equal(r.status,405);
});

