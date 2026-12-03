import {runOne,message} from './core.mjs';
import assert from 'node:assert/strict';
async function scenario({claim=[{job_id:'j',attempt_token:'t'}],permission=[{recipient:'owner@example.com',language:'en',is_test:true}],sendResult='accepted',record=true,throwSend=false,throwRecord=false}={}){
  const calls=[],mails=[];
  const result=await runOne(async(name,args)=>{calls.push([name,args]);if(name==='claim_welcome_email')return claim;if(name==='authorize_welcome_email')return permission;if(name==='record_welcome_email'){if(throwRecord)throw Error('test');return record;}throw Error('unexpected');},async mail=>{mails.push(mail);if(throwSend)throw Error('test');return sendResult;},'owner@example.com');
  return {result,calls,mails};
}
const tests=[
 async()=>{let x=await scenario({claim:[]});assert.equal(x.result.status,'no_job');assert.equal(x.mails.length,0);assert.equal(x.calls.length,1);},
 async()=>{let x=await scenario({permission:[]});assert.equal(x.result.status,'not_authorized');assert.equal(x.mails.length,0);},
 async()=>{let x=await scenario();assert.equal(x.result.accepted,1);assert.equal(x.mails[0].to,'owner@example.com');assert.match(x.mails[0].subject,/^\[TEST\]/);assert.deepEqual(x.calls[2][1],{p_job_id:'j',p_attempt_token:'t',p_outcome:'accepted'});},
 async()=>{let x=await scenario({permission:[{recipient:'owner@example.com',language:'es',is_test:true}]});assert.match(x.mails[0].subject,/^\[PRUEBA\]/);assert.match(x.mails[0].text,/Escrituras/);},
 async()=>{let x=await scenario({permission:[{recipient:'wrong@example.com',language:'en',is_test:true}]});assert.equal(x.mails.length,0);assert.equal(x.result.status,'failed');},
 async()=>{let x=await scenario({permission:[{recipient:'new@example.com',language:'es',is_test:false}]});assert.equal(x.mails[0].to,'new@example.com');assert.doesNotMatch(x.mails[0].subject,/PRUEBA/);},
 async()=>{let x=await scenario({throwSend:true});assert.equal(x.result.status,'unknown');assert.equal(x.mails.length,1);},
 async()=>{let x=await scenario({record:false});assert.equal(x.result.status,'outcome_unconfirmed_do_not_retry');assert.equal(x.mails.length,1);},
 async()=>{let x=await scenario({throwRecord:true});assert.equal(x.result.accepted,null);},
 async()=>{let x=await scenario({sendResult:'failed'});assert.equal(x.result.accepted,0);},
 async()=>{let x=await scenario({permission:[{recipient:'a@example.com\nBcc:b@example.com',language:'en',is_test:false}]});assert.equal(x.mails.length,0);},
 async()=>{let x=await scenario({permission:[{recipient:'a@example.com',language:'fr',is_test:false}]});assert.equal(x.mails.length,0);},
 async()=>{let m=message('a@example.com','en',false);assert.equal(m.from.address,'solapath.team@gmail.com');assert.equal(m.replyTo,m.from.address);assert.equal(m.disableUrlAccess,true);}
];
for(const t of tests)await t();
console.log(tests.length+' mocked checks passed');
