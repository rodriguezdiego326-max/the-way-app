// Disposable export job only. No hosted target or production storage access.
// Reconcile backup contents with independently observed account closures.
// This tests the recovery operator, not a persistent retention policy.
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,appendFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export async function capture({sql,actorIds,sessions,admin,ok,origin}){
 assert.equal(origin,'http://127.0.0.1:54321');
 assert.equal(process.env.API_URL,origin);
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.SOLAPATH_COMBINED_TEST,'1');
 assert.equal(process.env.SOLAPATH_RECOVERY_TEST,'1');
 const {A,B,C}=actorIds;
 const ids=[A,B,C];
 assert.equal(new Set(ids).size,3);
 for(const id of ids)assert.match(id,/^[a-f0-9-]{36}$/);
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const dir=mkdtempSync(join(tmpdir(),'fixture-only-'));
 const journal=join(dir,'closed.ndjson');
 const source='rehearsal-cold',target='rehearsal-restored';
 for(const bucket of [source,target])ok(await admin.storage.createBucket(bucket,{public:false}),'create private fixture');
 const input=admin.storage.from(source),output=admin.storage.from(target);
 const count=b=>Number(sql("select count(*) from storage.objects where bucket_id='"+b+"'"));
 const put=async(store,path,data)=>ok(await store.upload(path,data,{upsert:false,contentType:'application/octet-stream'}),'restore bytes');
 const get=async(store,path)=>Buffer.from(await ok(await store.download(path),'read fixture').arrayBuffer());
 // Keep a normalized purchase for the erased owner separate from paid access.
 const bind=id=>sql(`begin;
  update billing_candidate.purchase_binding_config set enabled=true where singleton;
  set local role service_role;
  select public.billing_bind_purchase('98001','${id}','98002',now(),now()-interval '1 second',
   'com.rfgforge.solapath.family.monthly',now()+interval '1 day');
  reset role;
  update billing_candidate.purchase_binding_config set enabled=false where singleton;
  commit;`);
 assert.equal(bind(A),'stored');
 const ledger=()=>sql(`select l.account_id=t.account_id,l.original_transaction_id,t.transaction_id,
  t.account_id='${A}',t.eligible,public.billing_release_enabled()
  from billing_candidate.lineages l join billing_candidate.observations t using(original_transaction_id)
  join billing_candidate.transaction_owners u using(transaction_id,original_transaction_id)
  where l.original_transaction_id='98001'`);
 assert.equal(ledger(),'t|98001|98002|t|t|f');
 const live=()=>sql('select u.id from auth.users u join public.profiles p on p.id=u.id order by u.id').split('\n');
 assert.deepEqual(live(),[...ids].sort());
 // Only the minimum restoration projection, never password hashes or sessions.
 const rows=id=>sql(`select jsonb_build_object(
  'account',p.id,
  'messages',(select coalesce(jsonb_agg(to_jsonb(m) order by m.id),'[]') from public.ask_messages m where user_id=p.id),
  'memories',(select coalesce(jsonb_agg(to_jsonb(m) order by m.id),'[]') from public.memories m where user_id=p.id),
  'usage',(select coalesce(jsonb_agg(to_jsonb(u) order by u.day_utc,u.feature),'[]') from billing_candidate.daily_usage u where account_id=p.id)
 ) from public.profiles p where p.id='${id}'`);
 const backup=[];
 for(const id of ids){
  const file=id+'/same-name.bin',bytes=randomBytes(256),data=rows(id);
  assert.ok(data&&JSON.parse(data).usage.length===1);
  await put(input,file,bytes);
  assert.equal(digest(await get(input,file)),digest(bytes));
  backup.push({id,file,bytesHash:digest(bytes),data,dataHash:digest(data)});
 }
 assert.equal(count(source),3);
 assert.equal(count(target),0);
 console.log('PASS private synthetic backup from three active accounts plus a separate purchase record');
 const closed=async label=>{
  assert.ok(label==='A'||label==='B');
  const id=actorIds[label];
  assert.ok(!live().includes(id)&&!rows(id));
  appendFileSync(journal,JSON.stringify({owner:digest(id),event:'confirmed'})+'\n',{mode:0o600,flush:true});
 };
 async function restore(){
  assert.deepEqual(live(),[C]);
  const original=readFileSync(journal,'utf8');
  // Reconcile against this disposable run's independent expected closures.
  // Never reuse an in-memory plan across interrupted attempts.
  const confirmed=()=>{
   const markers=readFileSync(journal,'utf8').trim().split('\n').map(s=>JSON.parse(s));
   assert.deepEqual(markers,[A,B].map(id=>({owner:digest(id),event:'confirmed'})));
   return new Set(markers.map(e=>e.owner));
  };
  const plan=(snapshot,deleted,liveIds)=>{
   assert.ok(deleted instanceof Set&&liveIds instanceof Set,'missing recovery inputs');
   const selected=[];
   for(const entry of snapshot){
    assert.ok(ids.includes(entry.id)&&entry.file===entry.id+'/same-name.bin','file owner mismatch');
    if(deleted.has(digest(entry.id)))continue;
    assert.ok(liveIds.has(entry.id),'unreconciled owner');
    assert.ok(digest(entry.data)===entry.dataHash&&JSON.parse(entry.data).account===entry.id,'invalid backup');
    selected.push(entry);
   }
   return selected;
  };
  const deleted=confirmed();
  assert.throws(()=>plan(backup,null,new Set(ids)),/missing recovery/);
  assert.throws(()=>plan(backup,new Set([digest(A)]),new Set(live())),/unreconciled/);
  assert.throws(()=>plan([{...backup[2],file:backup[0].file}],deleted,new Set(ids)),/owner mismatch/);
  assert.throws(()=>plan([{...backup[2],data:backup[1].data}],deleted,new Set(ids)),/invalid backup/);
  assert.deepEqual(plan(backup,deleted,new Set(ids)).map(e=>e.id),[C]);
  assert.equal(count(target),0);
  // Restore into an isolated schema. Never write a row to auth, the live
  // application schema, or the entitlement ledger during restoration.
  sql('create schema drill_restore; revoke all on schema drill_restore from public,anon,authenticated,service_role; create table drill_restore.records(owner uuid primary key,data jsonb not null)');
  const replay=async interrupt=>{
   for(const record of plan(backup,confirmed(),new Set(live()))){
    const {id,file,data,bytesHash}=record;
    assert.ok(rows(id)===data,'active record drift');
    const bytes=await get(input,file);
    assert.ok(digest(bytes)===bytesHash,'file drift');
    const hex=Buffer.from(data).toString('hex');
    sql(`insert into drill_restore.records values('${id}',convert_from(decode('${hex}','hex'),'utf8')::jsonb) on conflict do nothing`);
    assert.ok(sql(`select data from drill_restore.records where owner='${id}'`)===data);
    if(interrupt)throw Error('restore interrupted');
    if(!count(target))await put(output,file,bytes);
    assert.ok(digest(await get(output,file))===bytesHash);
   }
  };
  await assert.rejects(replay(true),/restore interrupted/);
  assert.equal(count(target),0);
  const incomplete=original.split('\n')[0]+'\n';
  for(const corrupted of [null,incomplete,original+incomplete,original+'{',original.replace('confirmed','pending')]){
   if(corrupted===null)rmSync(journal);
   else writeFileSync(journal,corrupted,{mode:0o600,flush:true});
   await assert.rejects(replay(false),e=>['ENOENT','ERR_ASSERTION'].includes(e.code)||e instanceof SyntaxError);
   assert.equal(count(target),0);
   assert.equal(sql('select owner from drill_restore.records'),C);
  }
  writeFileSync(journal,original,{mode:0o600,flush:true});
  console.log('PASS missing, truncated, duplicate, malformed and unconfirmed deletion history blocked resumed file recovery');
  // Change only the disposable backup copy and the isolated restore target.
  // A mismatched byte or an existing inconsistent row must not be overwritten.
  const file=backup[2].file,good=await get(input,file);
  const altered=Buffer.from(good);altered[0]^=1;
  ok(await input.remove([file]),'replace fixture');
  await put(input,file,altered);
  await assert.rejects(replay(false),/file drift/);
  assert.equal(count(target),0);
  ok(await input.remove([file]),'remove damaged backup');
  await put(input,file,good);
  sql("update drill_restore.records set data='{}'::jsonb");
  await assert.rejects(replay(false),e=>e.code==='ERR_ASSERTION');
  assert.equal(sql('select data from drill_restore.records'),'{}');
  assert.equal(count(target),0);
  sql('delete from drill_restore.records');
  await replay(false);
  ok(await output.remove([file]),'simulate target drift');
  await put(output,file,altered);
  await assert.rejects(replay(false),e=>e.code==='ERR_ASSERTION');
  assert.equal(digest(await get(output,file)),digest(altered));
  ok(await output.remove([file]),'clear damaged output');
  console.log('PASS altered backup bytes, inconsistent partial data and damaged restored bytes each stopped recovery without silent overwrite');
  await replay(false);await replay(false);
  assert.equal(count(target),1);
  assert.ok(sql('select owner from drill_restore.records')===C);
  for(const e of backup.slice(0,2))assert.ok((await output.download(e.file)).error);
  assert.ok((await sessions.C.storage.from(target).download(backup[2].file)).error);
  assert.equal(ledger(),'t|98001|98002|t|t|f');
  assert.equal(bind(C),'ownership_conflict');
  assert.equal(ledger(),'t|98001|98002|t|t|f');
  assert.equal(sql('select count(*) from billing_candidate.family_seats where state=\'accepted\''),'0');
  assert.equal(sql('select count(*) from public.account_deletion_audit'),'2');
  console.log('PASS two independent deletion entries suppressed stale approvals, interrupted restore resumed twice, survivor data and bytes matched, closed purchase stayed separate');
  ok(await input.remove(backup.map(e=>e.file)),'clear backup');
  ok(await output.remove([backup[2].file]),'clear recovered file');
  for(const bucket of [source,target]){
   assert.equal(count(bucket),0);
   ok(await admin.storage.deleteBucket(bucket),'clear private fixture');
  }
  sql('drop table drill_restore.records;drop schema drill_restore');
  rmSync(journal);rmSync(dir,{recursive:true});
  console.log('PASS no drill files, buckets or restore schema retained');
 }
 return {closed,restore};
}
