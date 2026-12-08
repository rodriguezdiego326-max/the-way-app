import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
for(const f of ['entitlement-storage.sql','family-seats.sql'])await db.exec(readFileSync(new URL('./'+f,import.meta.url),'utf8'));
after(async()=>db.close());
const id=n=>'bb60bd46-25f0-4baa-abe0-'+String(n).padStart(12,'0');
const owner=id(1),adult=id(2),second=id(3),child=id(4),outsider=id(5),family=id(10),otherFamily=id(11);
const now=Date.now(),iso=t=>new Date(t).toISOString();
async function roleQuery(role,sql,args=[]){await db.exec('set role '+role);try{return await db.query(sql,args)}finally{await db.exec('reset role')}}
const rpc=async(name,args=[],role='service_role')=>(await roleQuery(role,'select billing_candidate.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;
const invite=(actor=owner,target=adult,f=family)=>rpc('invite_family_seat',[actor,f,target]);
const accept=(actor,i)=>rpc('accept_family_seat',[actor,i]);
const revoke=(actor,i)=>rpc('revoke_family_seat',[actor,i]);
const resolve=actor=>rpc('resolve_shared_family',[actor]);
async function record(actor,original,transaction,plan='family',status=1,eligible=true,offset=0){
 return rpc('record_observation',[original,actor,transaction,iso(now-60000+offset),iso(now-60000+offset),'com.rfgforge.solapath.'+plan+'.monthly',status,iso(now+3600000),eligible,'Production']);
}
await db.query("insert into billing_candidate.family_membership_fixture values ($1,$2,$3,'OWNER',true),($1,$4,$5,'ADULT',true),($1,$6,$7,'ADULT',true),($1,$8,$9,'ADULT',false),($10,$11,$12,'OWNER',true)",[family,owner,id(101),adult,id(102),second,id(103),child,id(104),otherFamily,outsider,id(105)]);
test('free and Personal Plus cannot allocate a family subscription seat',async()=>{
 assert.equal(await invite(),null);
 assert.equal(await record(owner,'101','201','plus'),'stored');
 assert.equal(await invite(),null);
 assert.equal(await record(owner,'101','202','family',1,true,1000),'stored');
});
test('only the owner with paid Family may invite an existing eligible adult in that family',async()=>{
 for(const [actor,target,f] of [[adult,second,family],[owner,owner,family],[owner,child,family],[owner,outsider,family],[owner,adult,otherFamily]])assert.equal(await invite(actor,target,f),null);
});
let seat;
test('targeted invitation reserves one additional seat but does not grant until accepted',async()=>{
 seat=await invite();assert.ok(seat);
 assert.equal(await invite(owner,second),null);
 assert.equal(await resolve(adult),null);
 assert.equal(await accept(outsider,seat),false);
 assert.equal(await accept(owner,seat),false);
 assert.equal(await accept(adult,seat),true);
 assert.equal(await accept(adult,seat),false);
 assert.equal(await resolve(adult),family);
 assert.equal(await resolve(second),null);
 assert.equal(await rpc('resolve_purchaser',[adult]),'free');
});
test('revoking the subscription suspends shared access without deleting membership',async()=>{
 assert.equal(await record(owner,'101','202','family',5,false,2000),'stored');
 assert.equal(await resolve(adult),null);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.family_membership_fixture where account_id=$1',[adult])).rows[0].n,1);
 assert.equal(await record(owner,'101','203','family',1,true,3000),'stored');
 assert.equal(await resolve(adult),family);
});
test('leaving and rejoining does not revive an old seat consent',async()=>{
 await db.query('delete from billing_candidate.family_membership_fixture where account_id=$1',[adult]);
 assert.equal(await resolve(adult),null);
 await db.query("insert into billing_candidate.family_membership_fixture values($1,$2,$3,'ADULT',true)",[family,adult,id(202)]);
 assert.equal(await resolve(adult),null);
 assert.equal(await revoke(outsider,seat),false);
 assert.equal(await revoke(owner,seat),true);
 assert.equal(await revoke(adult,seat),false);
});
test('recipient can relinquish access and payer can allocate a replacement',async()=>{
 const next=await invite(owner,second);assert.ok(next);
 assert.equal(await accept(second,next),true);
 assert.equal(await resolve(second),family);
 assert.equal(await revoke(second,next),true);
 assert.equal(await resolve(second),null);
 const replacement=await invite();assert.ok(replacement);
 assert.equal(await revoke(owner,replacement),true);
});
test('expired invitation cannot be accepted and may be replaced',async()=>{
 const old=await invite();assert.ok(old);
 await db.query("update billing_candidate.family_seats set expires_at=clock_timestamp()-interval '1 second' where invitation_id=$1",[old]);
 assert.equal(await accept(adult,old),false);
 const next=await invite(owner,second);assert.ok(next);assert.notEqual(old,next);
 assert.equal(await revoke(owner,next),true);
});
test('unprivileged roles cannot allocate, accept, revoke or read seats',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc('invite_family_seat',[owner,family,adult],role),/permission denied/);
  await assert.rejects(rpc('accept_family_seat',[adult,seat],role),/permission denied/);
  await assert.rejects(rpc('revoke_family_seat',[owner,seat],role),/permission denied/);
  await assert.rejects(rpc('resolve_shared_family',[adult],role),/permission denied/);
 }
 await assert.rejects(roleQuery('service_role','select * from billing_candidate.family_seats'),/permission denied/);
});
