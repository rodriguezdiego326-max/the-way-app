import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const js=await build({entryPoints:['src/lib/ownedAskHistory.ts'],bundle:true,platform:'node',write:false,
 format:'cjs',external:['@/lib/supabase']});
function fixture({status=0,change=false,mode='exact'}={}){
 const trace={writes:0,reads:0};
 let id,current='a';
 const client={
  auth:{getSession:async()=>({data:{session:{user:{id:current},access_token:"fixture-"+current}}})},
  rpc(name,args){
   trace.writes++;
   assert.equal(name,'start_ask_chat_v1');
   id=args.p_chat;
   return {abortSignal(){
    if(change)current='b';
    if(status===null)throw Error('network');
    return status===200?{status,data:{account:'a',chat:id,message:'m'}}:{status,error:{}};
   }};
  },
  from(table){
   trace.reads++;
   const parent={id,user_id:'a',archived_at:mode==='archived'?'yesterday':null};
   const row={id:'m',user_id:mode==='foreign'?'b':'a',conversation_id:id,role:'user',body:mode==='changed'?'Other':'Question'};
   const data=mode==='two'?[row,{...row,id:'n'}]:[row];
   return {select(){return this},eq(){return this},is(){return this},order(){return this},range(){return this},
    abortSignal(){return table==='ask_conversations'?{maybeSingle:async()=>({data:parent})}:{count:data.length,data}}};
  }
 };
 const mod={exports:{}};
 new Function('require','module',js.outputFiles[0].text)(()=>({supabase:client}),mod);
 return {trace,run:()=>mod.exports.startAskChat('a','Question','life','en'),id:()=>id};
}
for(const status of [0,408,503,null])test('lost first reply '+status+' reads exact chat with parent recheck without repeating the write',async()=>{
 const f=fixture({status});
 assert.equal(await f.run(),f.id());
 assert.deepEqual(f.trace,{writes:1,reads:3});
});
for(const mode of ['foreign','changed','two','archived'])test('Read-back with '+mode+' result cannot confirm a new chat',async()=>{
 const f=fixture({mode});
 await assert.rejects(f.run(),/conversation_unconfirmed/);
 assert.equal(f.trace.writes,1);
});
for(const status of [0,200])test('account switch blocks recovery or display after '+status,async()=>{
 const f=fixture({status,change:true});
 await assert.rejects(f.run(),/account_changed/);
 assert.deepEqual(f.trace,{writes:1,reads:0});
});
test('explicit denial and success both skip fallback reads',async()=>{
 const ok=fixture({status:200}),denied=fixture({status:403});
 assert.equal(await ok.run(),ok.id());
 await assert.rejects(denied.run(),/conversation_unconfirmed/);
 for(const f of [ok,denied])assert.deepEqual(f.trace,{writes:1,reads:0});
});
