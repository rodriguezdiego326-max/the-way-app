import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {cleanupLegacyStorage,BUCKET} from './legacyStorageCleanup.mjs';
import {createLegacyStoragePort} from './storageApiAdapter.mjs';
import {advanceClosure} from './closureProgress.mjs';
const [db,storage,authIP,keyfile]=process.argv.slice(2);
let stage='preflight',checks=0;
class FixtureFailure extends Error {}
const check=(v,label)=>{if(!v)throw new FixtureFailure(label);};
const pass=label=>{checks++;console.log('PASS '+label);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
const quoted=x=>{check(typeof x==='string'&&(uuid.test(x)||/^[a-f0-9]{64}$/.test(x)),'non-fixture data parameter');return "'"+x+"'";};
const errCode=e=>String(e??'').match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1]??'unclassified';
const childEnv={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C.UTF-8'};
const docker=(args,input)=>{const p=spawnSync('docker',args,{input,encoding:'utf8',env:childEnv,timeout:30000,maxBuffer:4*1024*1024});if(p.status!==0||p.error)throw new FixtureFailure('fixture command '+errCode(p.stderr));return p.stdout.trim();};
function launch(args,input){
 return new Promise((resolve,reject)=>{
 const p=spawn('docker',args,{env:childEnv,stdio:['pipe','pipe','pipe']});let out='',err='',settled=false;
 const timer=setTimeout(()=>{p.kill();if(!settled){settled=true;reject(Error('fixture child timeout'));}},30000);
 p.stdout.on('data',x=>{out+=x;if(out.length>4*1024*1024)p.kill();});p.stderr.on('data',x=>{err+=x;if(err.length>4*1024*1024)p.kill();});
 p.on('error',()=>{if(!settled){settled=true;clearTimeout(timer);reject(Error('fixture child process'));}});
 p.on('close',code=>{if(!settled){settled=true;clearTimeout(timer);resolve({code,out:out.trim(),sqlstate:errCode(err)})}});
 p.stdin.on('error',()=>{});p.stdin.end(input);
 });
}
const psqlArgs=['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h','/var/run/postgresql','-U','postgres','-d','postgres'];
const sql=q=>docker(psqlArgs,q+'\n');
const role=(r,q)=>{check(['fixture_route','fixture_observer','fixture_eraser','fixture_writer','authenticated','service_role'].includes(r),'fixture role');return sql('SET ROLE '+r+'; '+q);};
const j=(r,q)=>JSON.parse(role(r,q));
async function deny(r,q){const v=await launch(psqlArgs,'SET ROLE '+r+'; '+q+'\n');check(v.code!==0&&v.sqlstate==='42501','real privilege must deny');}
const truth=(q,label)=>check(sql(q)==='t',label);
function api(base,route,method='GET',token,body,mime){
 return launch(['exec','-i',storage,'node','/tmp/actual-closure-client.mjs',authIP],JSON.stringify({base,route,method,token,body,mime})).then(p=>{
 check(p.code===0,'local API transport');const d=JSON.parse(p.out),bytes=Buffer.from(d.bytes,'base64');let json=null;try{json=JSON.parse(bytes.toString('utf8'));}catch{}return {status:d.status,bytes,json};
 });
}
const ok=(r,label)=>{check(r.status>=200&&r.status<300,label+' HTTP '+r.status);return r;};
const missing=(r)=>r.status===404||(r.status===400&&String(r.json?.statusCode)==='404');
const noSuccess=(r,label)=>check(r.status>=400&&r.status<600,label+' HTTP '+r.status);
const fileCount=()=>{
 const raw=docker(['exec',storage,'sh','-c','test -d /mnt || exit 1; files=$(find /mnt -type f) || exit 1; if [ -z "$files" ]; then echo 0; else printf "%s\n" "$files" | wc -l; fi']).trim();
 if (!/^\d+$/.test(raw)) throw new Error('invalid backing file count');
 return Number(raw);
};
const rpcArgs=s=>[s.owner,s.closure,s.session].map(quoted).join(',');
const inventory=(s,l)=>j('fixture_observer','SELECT fixture.inventory('+rpcArgs(s)+','+quoted(l)+');');
const observe=(f,s,l)=>role('fixture_observer','SELECT fixture.'+f+'('+rpcArgs(s)+(l?','+quoted(l):'')+');')==='t';
const getState=s=>j('fixture_route','SELECT fixture.state('+rpcArgs(s)+');');
const job=randomUUID();
const name=(id,n)=>id+'/'+job+'/part-'+n+'.m4a';
const url=(id,n)=>'/object/'+BUCKET+'/'+name(id,n);
const readURL=(id,n)=>'/object/authenticated/'+BUCKET+'/'+name(id,n);
const payload=()=>Buffer.from('isolated synthetic bytes '+randomBytes(20).toString('hex'));
async function account(){
 const email='fixture-'+randomUUID()+'@example.invalid',password='Fixture!'+randomBytes(24).toString('hex');
 ok(await api('auth','/signup','POST',undefined,{email,password}),'signup');
 const log=ok(await api('auth','/token?grant_type=password','POST',undefined,{email,password}),'login').json;
 const me=ok(await api('auth','/user','GET',log.access_token),'Auth identity').json;
 const claims=JSON.parse(Buffer.from(log.access_token.split('.')[1],'base64url'));
 check(uuid.test(me.id)&&me.id===log.user.id&&claims.sub===me.id&&uuid.test(claims.session_id),'actual Auth issued identity and session');
 return {owner:me.id,session:claims.session_id,token:log.access_token,refresh:log.refresh_token,email,password};
}
const selectOwner=o=>quoted(o.owner??o);
async function waitSQL(q,label,limit=60){for(let i=0;i<limit;i++){if(sql(q)==='t')return;await sleep(100);}throw new FixtureFailure(label);}
try{
 check(/^[a-f0-9]{64}$/.test(db)&&/^[a-f0-9]{64}$/.test(storage)&&isIP(authIP)===4,'validated fixture containers');
 const key=readFileSync(keyfile,'utf8').trim();check(key.length>20,'ephemeral fixture key');
 stage='actual service readiness';
 let ready=false;
 for(let i=0;i<30;i++){try{let [a,b]=await Promise.all([api('auth','/health'),api('storage','/status')]);if(a.status===200&&b.status===200){ready=true;break;}}catch{}await sleep(1000);}
 check(ready,'actual service health');pass('real isolated GoTrue and Storage HTTP readiness');
 stage='real signup and storage baseline';
 const a=await account(),b=await account();
 truth("SELECT count(*)=2 AND count(DISTINCT id)=2 FROM auth.users WHERE id IN ("+selectOwner(a)+','+selectOwner(b)+');','auth users positive');
 truth("SELECT count(*)=2 FROM auth.sessions WHERE id IN ("+quoted(a.session)+','+quoted(b.session)+');','sessions positive');
 pass('two real Auth identities and bound persisted sessions');
 const p0=payload(),p1=payload(),peerPayload=payload(),peerLate=payload(),late=payload();
 const upload=(o,n,data)=>api('storage',url(o.owner,n),'POST',o.token,data.toString('base64'),'audio/mp4');
 const read=(o,n,token=o.token)=>api('storage',readURL(o.owner,n),'GET',token);
 const ups=await Promise.all([upload(a,0,p0),upload(a,1,p1),upload(b,0,peerPayload)]);
 ups.forEach(x=>ok(x,'parallel synthetic upload'));
 check((await read(a,0)).bytes.equals(p0)&&(await read(a,1)).bytes.equals(p1)&&(await read(b,0)).bytes.equals(peerPayload),'byte exact positive control');
 truth("SELECT count(*)=3 FROM storage.objects WHERE bucket_id='"+BUCKET+"';",'metadata count');
 check(fileCount()===3,'actual backing file baseline count');
 noSuccess(await read(a,0,b.token),'cross-account object read');
 pass('parallel actual Storage uploads, owner readback, metadata and backing files; peer cross-read denied');
 // Do not intentionally call Auth hard-delete before storage erasure; the
 // fixture admission gate below demonstrates this safe sequencing refusal.
 stage='native writer and closure contention';
 const pre='fixture_pre_writer',closer='fixture_closer',lateWriter='fixture_late_writer';
 const rcpt=hash(randomBytes(32));
 const prepareArgs=[a.owner,a.session,rcpt].map(quoted).join(',');
 const before=launch(psqlArgs,"SET application_name='"+pre+"'; BEGIN; SET LOCAL ROLE fixture_writer; INSERT INTO fixture.personal(owner,body) VALUES("+selectOwner(a)+",'before'); SELECT pg_sleep(4); COMMIT;\n");
 await waitSQL("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='"+pre+"' AND wait_event='PgSleep');",'pre-fence writer lock not held');
 const closure=launch(psqlArgs,"SET application_name='"+closer+"'; BEGIN; SET LOCAL ROLE fixture_route; SET LOCAL lock_timeout='14s'; SELECT fixture.prepare("+prepareArgs+"); SELECT pg_sleep(6); COMMIT;\n");
 await waitSQL("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='"+closer+"' AND wait_event_type='Lock' AND wait_event='advisory');",'closure did not wait on pre-fence writer');
 check((await before).code===0,'pre-fence writer committed');
 await waitSQL("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='"+closer+"' AND wait_event='PgSleep');",'closure fence not held');
 const writer=launch(psqlArgs,"SET application_name='"+lateWriter+"'; BEGIN; SET LOCAL ROLE fixture_writer; SET LOCAL lock_timeout='12s'; INSERT INTO fixture.personal(owner,body) VALUES("+selectOwner(a)+",'late'); COMMIT;\n");
 const pendingUpload=upload(a,2,late);
 const pendingPeer=upload(b,1,peerLate);
 await waitSQL("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='"+lateWriter+"' AND wait_event_type='Lock' AND wait_event='advisory');",'late native writer did not wait');
 const pr=await closure;check(pr.code===0,'owner fence committed');const cid=pr.out.split(/\s+/)[0];check(uuid.test(cid),'closure UUID');
 const scope={owner:a.owner,closure:cid,session:a.session};
 const wr=await writer;check(wr.code!==0&&wr.sqlstate==='42501','late native writer rejected after waiting');pass('native concurrent connections: closure waits for first writer, subsequent writer waits then fails closed');
 const [la,pa]=await Promise.all([pendingUpload,pendingPeer]);noSuccess(la,'concurrent actual Storage owner upload failed closed');ok(pa,'peer concurrent upload');
 check((await read(b,1)).bytes.equals(peerLate),'peer concurrent payload intact');
 truth("SELECT count(*)=1 FROM fixture.personal WHERE owner="+selectOwner(a)+" AND body='before';",'pre-fence data exists');
 truth("SELECT NOT EXISTS(SELECT FROM storage.objects WHERE name='"+name(a.owner,2)+"');",'late Storage metadata absent');
 check(fileCount()===4,'actual backing file count after failed racing upload');
 pass('real concurrent Storage writer rejected with no observed orphan; peer concurrent upload preserved');
 stage='fenced permission boundaries';
 check(role('fixture_route','SELECT fixture.prepare('+prepareArgs+');')===cid,'same receipt idempotent');
 check(role('fixture_route','SELECT fixture.prepare('+[a.owner,a.session,hash(randomBytes(32))].map(quoted).join(',')+');')==='','replacement receipt refused');
 const state=getState(scope),lease=state.lease;check(uuid.test(lease),'scope lease');
 noSuccess(await read(a,0),'fenced user Storage read');
 noSuccess(await upload(a,3,late),'fenced user Storage write');
 const ownerRemove=await api('storage','/object/'+BUCKET,'DELETE',a.token,{prefixes:[name(a.owner,0)]});
 // Some Storage APIs return success with zero deleted rows under RLS; positive DB/readback is decisive.
 truth("SELECT EXISTS(SELECT FROM storage.objects WHERE name='"+name(a.owner,0)+"');",'fenced owner delete did not remove object');
 check(fileCount()===4,'fenced owner operations no backing file removal/addition');
 pass('fenced Auth JWT denied real Storage read/write; owner delete cannot remove object');
 await deny('fixture_route','SELECT fixture.observe_final('+rpcArgs(scope)+');');
 await deny('fixture_observer','SELECT * FROM fixture.closure;');
 await deny('fixture_route','SELECT fixture.inventory('+rpcArgs(scope)+','+quoted(lease)+');');
 const wrong={...scope,owner:b.owner};
 await deny('fixture_observer','SELECT fixture.inventory('+rpcArgs(wrong)+','+quoted(lease)+');');
 const inv=inventory(scope,lease);
 check(inv.length===2&&inv.every(x=>x.owner===a.owner||x.owner_id===a.owner),'scoped positive target inventory');
 truth("SELECT count(*)=2 FROM storage.objects WHERE split_part(name,'/',1)="+selectOwner(a)+"::text;",'independent baseline');
 check(!observe('observe_storage',scope,lease),'observer cannot attest while metadata present');
 pass('separate DB observer scoped inventory, positive control; route, broad and wrong-owner evidence denied');
 // Direct service-role insert through actual Storage API must also be fenced.
 const svcUp=await api('storage',url(a.owner,4),'POST',key,late.toString('base64'),'audio/mp4');
 noSuccess(svcUp,'service-role Storage insertion fenced');truth("SELECT NOT EXISTS(SELECT FROM storage.objects WHERE name='"+name(a.owner,4)+"');",'service upload metadata absent');
 check(fileCount()===4,'service rejected upload no added backing file');pass('actual service-role upload blocked by path-bound metadata trigger');
 stage='actual cleanup using prior scoped cleanup module';
 const authority={
 read:async s=>getState(s),
 commitData:async s=>role('fixture_route','SELECT fixture.commit_data('+rpcArgs(s)+');')==='t',
 authorizeAuth:async s=>{const f=role('fixture_route','SELECT fixture.authorize_auth('+rpcArgs(s)+');');return f?{...s,finalizer:f}:null;}
 };
 let authCalls=0;
 const authPort={remove:async(o,f)=>{check(o===a.owner,'bound Auth target');check(role('fixture_eraser','SELECT fixture.claim_auth('+rpcArgs(scope)+','+quoted(f)+');')==='t','one-shot actual Auth claim');authCalls++;const r=await api('auth','/admin/users/'+a.owner,'DELETE',key,{should_soft_delete:false});ok(r,'actual GoTrue hard delete');throw Error('simulated lost successful response');}};
 const first=await advanceClosure(scope,authority,authPort);check(first.status==='pending'&&first.reason==='storage-or-disposition','storage observation gates data');
 const ss={owner:a.owner,closure:cid,lease};
 const port=createLegacyStoragePort({storage:{from(bucket){check(bucket===BUCKET,'fixed bucket');return {
 async list(folder,opts){const r=await api('storage','/object/list/'+bucket,'POST',key,{prefix:folder,...opts});return {data:r.json,error:r.status>=200&&r.status<300?null:'request denied'};},
 async remove(paths){const r=await api('storage','/object/'+bucket,'DELETE',key,{prefixes:paths});return {data:r.json,error:r.status>=200&&r.status<300?null:'request denied'};}
 };}}},a.owner);
 const rp={
 admission:async s=>{const v=getState(scope);return {...s,state:v.state,legacyPathOnly:true,allWritersFenced:v.writersFenced,providerOperationsSettled:true,multipartSettled:true,exportsSettled:true,unversionedScopeQualified:true,soleLeaseCurrent:v.lease===s.lease};},
 inventory:async()=>({rows:inventory(scope,lease),complete:true})
 };
 const result=await cleanupLegacyStorage(ss,rp,port);
 check(result.status==='legacy-metadata-empty'&&result.acknowledged===2&&result.independentlyConfirmed===false,'actual scoped cleanup '+result.status+(result.reason?' '+result.reason:''));
 pass('reviewed cleanup module exercised actual paginated Storage list and batch remove; acknowledgment not final proof');
 stage='independent storage readback';
 // Fresh child HTTP processes and separate DB role; service token has broad
 // synthetic privilege, not an actual constrained production observer credential.
 for(let n=0;n<2;n++){const rr=await read(a,n,key);check(missing(rr),'actual independent provider absent HTTP '+rr.status);}
 check((await read(b,0,key)).bytes.equals(peerPayload)&&(await read(b,1,key)).bytes.equals(peerLate),'peer file positive readback');
 check(inventory(scope,lease).length===0&&fileCount()===2,'target metadata and all backing bytes accounted for');
 check(observe('observe_storage',scope,lease),'separate observer storage attestation');
 pass('independent actual provider 404, scoped database inventory, physical file count and peer positive bytes');
 stage='data and actual GoTrue finalization';
 const second=await advanceClosure(scope,authority,authPort);
 check(second.status==='pending'&&second.reason==='data-observation','data commit hold');
 truth('SELECT NOT EXISTS(SELECT FROM fixture.personal WHERE owner='+selectOwner(a)+') AND EXISTS(SELECT FROM auth.users WHERE id='+selectOwner(a)+');','data commit while Auth remains');
 check(observe('observe_data',scope),'separate observation of data commit');
 check(!observe('observe_final',scope),'cannot confirm before Auth removal');
 const third=await advanceClosure(scope,authority,authPort);check(third.status==='pending'&&third.reason==='auth-result-unconfirmed','lost ACK pending');
 const fourth=await advanceClosure(scope,authority,authPort);check(fourth.status==='pending'&&fourth.reason==='await-independent-confirmation'&&authCalls===1,'one-shot no double call');
 pass('actual GoTrue hard delete following persisted one-shot authorization; lost successful response stays pending without reissue');
 const missingAuth=await api('auth','/admin/users/'+a.owner,'GET',key);check(missingAuth.status===404,'independent GoTrue admin lookup absent HTTP '+missingAuth.status);
 noSuccess(await api('auth','/user','GET',a.token),'deleted Auth identity token');
 noSuccess(await api('auth','/token?grant_type=password','POST',undefined,{email:a.email,password:a.password}),'deleted account password');
 noSuccess(await api('auth','/token?grant_type=refresh_token','POST',undefined,{refresh_token:a.refresh}),'deleted account refresh');
 truth('SELECT NOT EXISTS(SELECT FROM auth.users WHERE id='+selectOwner(a)+') AND NOT EXISTS(SELECT FROM auth.sessions WHERE user_id='+selectOwner(a)+') AND NOT EXISTS(SELECT FROM auth.identities WHERE user_id='+selectOwner(a)+');','independent auth rows absent');
 check((await read(b,0)).bytes.equals(peerPayload)&&(await read(b,1)).bytes.equals(peerLate),'peer bytes still intact');
 ok(await api('auth','/user','GET',b.token),'peer still authenticates');
 check(fileCount()===2&&inventory(scope,lease).length===0,'independent post-Auth file and metadata integrity');
 check(observe('observe_final',scope),'separate scoped final attestation');
 check((await advanceClosure(scope,authority,authPort)).status==='complete'&&authCalls===1,'only observer final state completes');
 pass('real Auth identity/admin/password/refresh removal, SQL user/session/identity absence, peer account and byte-exact files preserved; observer-only completion');
 console.log('ACTUAL_API_E2E_PASS checks='+checks);
}catch(e){console.error('STOP '+stage+' — '+(e instanceof FixtureFailure?e.message:'unexpected fixture error; details withheld').replace(/[^a-zA-Z0-9 _:+-]/g,'').slice(0,180));process.exitCode=1;}
