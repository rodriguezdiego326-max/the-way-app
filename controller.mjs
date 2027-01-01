import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {cleanupLegacyStorage,BUCKET} from './legacyStorageCleanup.mjs';
import {createLegacyStoragePort} from './storageApiAdapter.mjs';
import {advanceClosure} from './closureProgress.mjs';
const [db,storage,authIP,keyfile,nativeClient,dbIP,clientIP]=process.argv.slice(2);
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
const docker=(args,input,label='fixture command')=>{const p=spawnSync('docker',args,{input,encoding:'utf8',env:childEnv,timeout:30000,maxBuffer:4*1024*1024});if(p.status!==0||p.error)throw new FixtureFailure(label+' exit '+String(p.status??'transport')+' SQLSTATE '+errCode(p.stderr));return p.stdout.trim();};
function launch(args,input){
 return new Promise((resolve,reject)=>{
 const p=spawn('docker',args,{env:childEnv,stdio:['pipe','pipe','pipe']});let out='',err='',settled=false;
 const timer=setTimeout(()=>{p.kill();if(!settled){settled=true;reject(Error('fixture child timeout'));}},30000);
 p.stdout.on('data',x=>{out+=x;if(out.length>4*1024*1024)p.kill();});p.stderr.on('data',x=>{err+=x;if(err.length>4*1024*1024)p.kill();});
 p.on('error',()=>{if(!settled){settled=true;clearTimeout(timer);reject(Error('fixture child process'));}});
 p.on('close',code=>{if(!settled){settled=true;clearTimeout(timer);resolve({code,out:out.trim(),sqlstate:errCode(err),authDenied:/password authentication failed|SASL authentication failed/i.test(err)})}});
 p.stdin.on('error',()=>{});p.stdin.end(input);
 });
}
const psqlArgs=['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h','/var/run/postgresql','-U','postgres','-d','postgres'];
const sql=(q,label='native admin SQL')=>docker(psqlArgs,q+'\n',label);
const fixtureRoles=['fixture_route','fixture_observer','fixture_eraser','fixture_writer','fixture_support'];
const privateRoleArgs=r=>{
 check(fixtureRoles.includes(r),'fixture role');
 return ['exec','-i',nativeClient,'sh','-c','umask 077; PGPASSFILE="/tmp/actual-closure-$1.pgpass" exec psql -w -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h "$2" -U "$1" -d postgres','fixture-login',r,dbIP];
};
const role=(r,q)=>docker(privateRoleArgs(r),q+'\n','native login/query '+r);
const j=(r,q)=>JSON.parse(role(r,q));
async function deny(r,q){const v=await launch(privateRoleArgs(r),q+'\n');check(v.code!==0&&v.sqlstate==='42501','real privilege must deny '+r+' SQLSTATE '+v.sqlstate);}
const activeSessions=new Set();
function session(r){
 const p=spawn('docker',privateRoleArgs(r),{env:childEnv,stdio:['pipe','pipe','pipe']});
 let out='',err='',result=null,error=false,index=0;
 const prefix='/tmp/actual-closure-handshake-'+randomUUID();
 const handle={p,send(q){check(!result&&!error,'native session already exited '+r+' '+(result?.sqlstate??'transport'));p.stdin.write(q+'\n');},request(q){
  check(!q.includes(';')&&!q.includes('\n'),'single handshake SQL');
  const path=prefix+'-'+(++index);
  // psql \g closes the query output; atomically publish only after close.
  handle.send(q+'\n\\g '+path+'.tmp\n\\! mv '+path+'.tmp '+path);
  return path;
 },async read(path,label,match,ms=15000){
  check(path.startsWith(prefix+'-')&&/^[-a-z0-9/]+$/.test(path),'private handshake path');
  const end=Date.now()+ms;
  while(Date.now()<end){
   const v=docker(['exec',nativeClient,'sh','-c','if [ -f "$1" ]; then cat "$1"; fi','fixture-handshake',path],undefined,'native handshake read');
   if(v){check(match(v),label+' unexpected output');return v;}
   if(result||error)throw new FixtureFailure(label+' child exit '+(result?.code??'transport')+' SQLSTATE '+(result?.sqlstate??'unclassified'));
   await sleep(80);
  }
  throw new FixtureFailure(label+' handshake timeout');
 },async finish(){
  const end=Date.now()+18000; while(!result&&!error&&Date.now()<end)await sleep(25);
  check(result&&!error,'native session did not exit '+r);
  return result;
 },status(){return result;},stop(){try{p.stdin.end();p.kill();}catch{}}};
 activeSessions.add(handle);
 p.stdout.on('data',x=>{out+=x;if(out.length>1024*1024)p.kill();});
 p.stderr.on('data',x=>{err+=x;if(err.length>1024*1024)p.kill();});
 p.on('error',()=>{error=true;activeSessions.delete(handle);});
 p.on('close',code=>{result={code,sqlstate:errCode(err)};activeSessions.delete(handle);});
 p.stdin.on('error',()=>{});
 handle.send("SET statement_timeout='24s'; SET idle_in_transaction_session_timeout='24s';");
 handle.pidPath=handle.request("SELECT pg_backend_pid()");
 return handle;
}
async function admitNativeRoles(owner){
 // Reproduce old role-switch mode before any credential/role changes; retain only boolean and SQLSTATE.
 const canSet=sql("SELECT pg_has_role(session_user,'fixture_writer','SET');","prior role SET capability catalog");
 check(['t','f'].includes(canSet),'old SET role catalog check');
 const prior=await launch(psqlArgs,"BEGIN; SET LOCAL ROLE fixture_writer; INSERT INTO fixture.personal(owner,body) VALUES("+quoted(owner)+",'permission-probe'); ROLLBACK;\n");
 console.log('DIAG prior writer SET role allowed='+canSet+' insert_rollback_exit='+String(prior.code)+' SQLSTATE='+prior.sqlstate);
 truth("SELECT NOT EXISTS(SELECT FROM fixture.personal WHERE owner="+quoted(owner)+");",'prior probe rolled back');
 if(canSet==='f') check(prior.code!==0&&prior.sqlstate==='42501','old SET role denial must agree with catalog');
 for(const r of fixtureRoles){
  const passphrase=randomBytes(32).toString('hex');
  sql("ALTER ROLE "+r+" LOGIN PASSWORD '"+passphrase+"';","enable isolated fixture login "+r);
  // Only synthetic private files inside the isolated native client container, never CLI secret argument/log.
  docker(['exec','-i',nativeClient,'sh','-c','umask 077; test ! -e "/tmp/actual-closure-$1.pgpass" && cat > "/tmp/actual-closure-$1.pgpass" && chmod 600 "/tmp/actual-closure-$1.pgpass"','fixture-passfile',r],dbIP+":5432:postgres:"+r+":"+passphrase+"\n","private fixture passfile "+r);
  check(role(r,"SELECT current_user=session_user AND session_user='"+r+"' AND inet_server_addr()='"+dbIP+"'::inet AND inet_client_addr()='"+clientIP+"'::inet AND current_database()='postgres' AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR NOT rolcanlogin));")==='t','separate local login least privilege '+r);
  const wrong=await launch(['exec','-i',nativeClient,'sh','-c','PGPASSFILE=/dev/null PGPASSWORD=fixture-intentionally-invalid exec psql -w -X -qAt -h "$2" -U "$1" -d postgres','fixture-negative',r,dbIP],'SELECT 1;\n');
  check(wrong.code!==0&&wrong.authDenied,'wrong password must be specifically rejected '+r);
  console.log('DIAG independently authenticated non-loopback fixture role '+r+' wrong_password_denied=true');
 }
 check(role('fixture_writer',"SELECT has_table_privilege(current_user,'fixture.personal','INSERT') AND NOT has_table_privilege(current_user,'fixture.closure','SELECT') AND NOT has_schema_privilege(current_user,'auth','USAGE');")==='t','writer scoped permissions');
 check(role('fixture_observer',"SELECT NOT has_table_privilege(current_user,'fixture.closure','SELECT') AND NOT has_table_privilege(current_user,'fixture.personal','INSERT') AND NOT has_schema_privilege(current_user,'auth','USAGE') AND NOT pg_has_role(current_user,'fixture_route','SET') AND NOT pg_has_role(current_user,'fixture_eraser','SET');")==='t','observer bounded independent permissions');
 await deny('fixture_writer','SELECT * FROM fixture.closure;');
 await deny('fixture_observer','SET ROLE fixture_route;');
 pass('separate container password-authenticated writer route eraser observer, wrong-password denial and least-privilege boundaries');
}
function tracked(promise){const state={done:false,result:null,error:null};state.promise=promise.then(v=>{state.done=true;state.result=v;return v;},e=>{state.done=true;state.error=e;return null;});return state;}
function ownerLockQuery(owner,pids,granted){
 check(pids.every(x=>Number.isSafeInteger(x)&&x>0),'native backend PID');
 const f=pids.length?' AND l.pid IN ('+pids.join(',')+')':'';
 return "WITH key AS (SELECT hashtextextended('solapath:closure:v2:'||"+quoted(owner)+"::uuid::text,0) k) SELECT EXISTS(SELECT FROM pg_locks l,key WHERE l.locktype='advisory' AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND l.objsubid=1 AND l.classid::bigint=((key.k >> 32)&4294967295::bigint) AND l.objid::bigint=(key.k&4294967295::bigint) AND l.mode='ExclusiveLock' AND l.granted="+(granted?'true':'false')+f+");";
}
async function waitNative(q,label,session,extra){
 const end=Date.now()+12000;
 while(Date.now()<end){
  const st=session?.status();
  if(st)throw new FixtureFailure(label+' child exit '+st.code+' SQLSTATE '+st.sqlstate);
  if(extra?.done)throw new FixtureFailure(label+' provider completed before observed waiting lock');
  if(sql(q)==='t')return;
  await sleep(80);
 }
 throw new FixtureFailure(label+' exact native lock not observed');
}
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
try{
 check([db,storage,nativeClient].every(x=>/^[a-f0-9]{64}$/.test(x))&&new Set([db,storage,nativeClient]).size===3&&[authIP,dbIP,clientIP].every(x=>isIP(x)===4&&(/^10\./.test(x)||/^192\.168\./.test(x)||/^172\.(1[6-9]|2[0-9]|3[01])\./.test(x)))&&new Set([authIP,dbIP,clientIP]).size===3,'validated fixture containers and private IPs');
 const key=readFileSync(keyfile,'utf8').trim();check(key.length>20,'ephemeral fixture key');
 stage='actual service readiness';
 let ready=false;
 for(let i=0;i<30;i++){try{let [a,b]=await Promise.all([api('auth','/health'),api('storage','/status')]);if(a.status===200&&b.status===200){ready=true;break;}}catch{}await sleep(1000);}
 check(ready,'actual service health');pass('real isolated GoTrue and Storage HTTP readiness');
 stage='real signup and storage baseline';
 const a=await account(),b=await account();
 truth("SELECT count(*)=2 AND count(DISTINCT id)=2 FROM auth.users WHERE id IN ("+selectOwner(a)+','+selectOwner(b)+');','auth users positive');
 truth("SELECT count(*)=2 FROM auth.sessions WHERE id IN ("+quoted(a.session)+','+quoted(b.session)+');','sessions positive');
 truth("SELECT count(DISTINCT user_id)=2 FROM auth.refresh_tokens WHERE user_id IN ("+selectOwner(a)+','+selectOwner(b)+');','positive Auth refresh records');
 pass('two real Auth identities and bound persisted sessions');
 // Source application rows, including the actual source welcome trigger; no private production data.
 sql("INSERT INTO public.profiles(id,display_name,onboarding_completed) VALUES("+selectOwner(a)+",'Synthetic target',true),("+selectOwner(b)+",'Synthetic peer',true) ON CONFLICT(id) DO UPDATE SET onboarding_completed=true; INSERT INTO public.sermon_notes(profile_id,notes) VALUES("+selectOwner(a)+",'Synthetic target note'),("+selectOwner(b)+",'Synthetic peer note');",'source profile / sermon-note seed');
 truth("SELECT count(*)=2 FROM private.welcome_email_jobs WHERE user_id IN ("+selectOwner(a)+","+selectOwner(b)+") AND status='suppressed' AND attempts=0;",'actual source welcome trigger suppressed baseline');
 pass('FULL_SOURCE_API_IDENTITIES_SOURCE_PROFILE_NOTE_AND_WELCOME_TRIGGER_PASS');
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
 stage='native writer permission admission';
 await admitNativeRoles(a.owner);
 stage='native writer and closure contention';
 const receiptSecret=randomBytes(32),rcpt=hash(receiptSecret);
 const receiptStatus=secret=>j('fixture_support','SELECT fixture.receipt_status('+quoted(hash(secret))+');');
 const receiptEquals=(secret,status)=>{const v=receiptStatus(secret);check(v.status===status&&Object.keys(v).sort().join(',')===(status==='receipt_unavailable'?'status':'accountDeletionComplete,providerConfirmed,status')&&(status==='receipt_unavailable'||(v.accountDeletionComplete===false&&v.providerConfirmed===false)),'receipt coarse state '+status);};
 // Generic legacy client envelope: no success before independently confirmed final state.
 const closureResponse=result=>result.status==='complete'?{status:200,body:{ok:true}}:{status:503,body:{ok:false,error:'deletion_failed',step:'auth'}};
 const prepareArgs=[a.owner,a.session,rcpt].map(quoted).join(',');
 // Three authenticated persistent psql sessions; commits only after exact pg_locks evidence.
 const pre=session('fixture_writer');
 const prePid=Number(await pre.read(pre.pidPath,'pre-writer PID',v=>/^\d+$/.test(v)));
 pre.send("BEGIN; INSERT INTO fixture.personal(owner,body) VALUES("+selectOwner(a)+",'before');");
 await pre.read(pre.request("SELECT 'PRE_INSERTED'"),'pre-fence insert',v=>v==='PRE_INSERTED');
 truth(ownerLockQuery(a.owner,[prePid],true),'pre-writer exact owner lock granted');
 // Confirm independent connection cannot see uncommitted insert.
 truth("SELECT NOT EXISTS(SELECT FROM fixture.personal WHERE owner="+selectOwner(a)+");",'pre-fence row uncommitted');
 const closer=session('fixture_route'),closePid=Number(await closer.read(closer.pidPath,'closure PID',v=>/^\d+$/.test(v)));
 closer.send("BEGIN; SET LOCAL lock_timeout='18s';");
 const resultPath=closer.request("SELECT fixture.prepare("+prepareArgs+")");
 await waitNative(ownerLockQuery(a.owner,[closePid],false),'closure waits on exact owner lock',closer);
 truth("SELECT "+prePid+"=ANY(pg_blocking_pids("+closePid+"));",'pre-writer actually blocks closer');
 pre.send("COMMIT;\n\\q");check((await pre.finish()).code===0,'pre-fence writer committed');
 const cid=await closer.read(resultPath,'closure result',v=>uuid.test(v));
 truth(ownerLockQuery(a.owner,[closePid],true),'closure exact owner lock granted');
 truth("SELECT count(*)=1 FROM fixture.personal WHERE owner="+selectOwner(a)+" AND body='before';",'pre-fence writer committed data');
 const scope={owner:a.owner,closure:cid,session:a.session};
 const writer=session('fixture_writer'),writerPid=Number(await writer.read(writer.pidPath,'late writer PID',v=>/^\d+$/.test(v)));
 writer.send("BEGIN; SET LOCAL lock_timeout='18s'; INSERT INTO fixture.personal(owner,body) VALUES("+selectOwner(a)+",'late'); COMMIT;\n\\q");
 await waitNative(ownerLockQuery(a.owner,[writerPid],false),'late writer waits on exact owner lock',writer);
 truth("SELECT "+closePid+"=ANY(pg_blocking_pids("+writerPid+"));",'closer actually blocks late writer');
 const pendingUpload=tracked(upload(a,2,late));
 const pendingPeer=tracked(upload(b,1,peerLate));
 // Third contender must be another backend waiting on the same owner lock.
 const other=ownerLockQuery(a.owner,[],false).replace(" AND l.granted=false"," AND l.granted=false AND l.pid NOT IN ("+[prePid,closePid,writerPid].join(',')+")");
 await waitNative(other,'actual Storage writer waits on owner key',closer,pendingUpload);
 const pa=await pendingPeer.promise;check(pa&&!pendingPeer.error,'peer actual upload transport');ok(pa,'peer concurrent upload');
 check(sql(ownerLockQuery(a.owner,[closePid],true))==='t','peer upload completed while closure holds exact owner lock');
 closer.send("COMMIT;\n\\q");check((await closer.finish()).code===0,'owner fence committed');
 const wr=await writer.finish();check(wr.code!==0&&wr.sqlstate==='42501','late native writer rejected after waiting SQLSTATE '+wr.sqlstate);
 pass('native concurrent authenticated transactions: exact owner lock granted, closure blocked by writer, late writer blocked by closure then denied 42501');
 const la=await pendingUpload.promise;check(la&&!pendingUpload.error,'owner racing upload transport');noSuccess(la,'concurrent actual Storage owner upload failed closed');
 check((await read(b,1)).bytes.equals(peerLate),'peer concurrent payload intact');
 truth("SELECT count(*)=1 FROM fixture.personal WHERE owner="+selectOwner(a)+" AND body='before';",'pre-fence data exists');
 truth("SELECT NOT EXISTS(SELECT FROM storage.objects WHERE name='"+name(a.owner,2)+"');",'late Storage metadata absent');
 check(fileCount()===4,'actual backing file count after failed racing upload');
 pass('actual Storage backend waited on exact owner lock, owner upload rejected no observed orphan, peer upload completed during closure');
 stage='fenced permission boundaries';
 check(role('fixture_route','SELECT fixture.prepare('+prepareArgs+');')===cid,'same receipt idempotent');
 check(role('fixture_route','SELECT fixture.prepare('+[a.owner,a.session,hash(randomBytes(32))].map(quoted).join(',')+');')==='','replacement receipt refused');
 check(role('fixture_route','SELECT fixture.prepare('+[a.owner,b.session,rcpt].map(quoted).join(',')+');')==='','wrong-session receipt refused');
 receiptEquals(receiptSecret,'awaiting_independent_observation');
 receiptEquals(randomBytes(32),'receipt_unavailable');
 for(const r of ['fixture_route','fixture_observer','fixture_eraser','fixture_writer'])await deny(r,'SELECT fixture.receipt_status('+quoted(rcpt)+');');
 for(const query of ['SELECT * FROM fixture.closure;','SELECT * FROM fixture.personal;','SELECT * FROM auth.users;','SELECT fixture.state('+rpcArgs(scope)+');','SELECT fixture.observe_final('+rpcArgs(scope)+');','SELECT fixture.prepare('+prepareArgs+');'])await deny('fixture_support',query);
 pass('RECEIPT_SCOPED_NATIVE_PERMISSIONS_AND_WRONG_SECRET_PASS');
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
 // Fresh child HTTP processes and separately password-authenticated DB observer; service token has broad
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
 receiptEquals(receiptSecret,'awaiting_independent_observation');
 check(JSON.stringify(closureResponse(third))===JSON.stringify({status:503,body:{ok:false,error:'deletion_failed',step:'auth'}}),'lost acknowledgement legacy response remains failure');
 pass('RECEIPT_LOST_AUTH_ACK_AND_LEGACY_PENDING_PASS');
 pass('actual GoTrue hard delete following persisted one-shot authorization; lost successful response stays pending without reissue');
 const missingAuth=await api('auth','/admin/users/'+a.owner,'GET',key);check(missingAuth.status===404,'independent GoTrue admin lookup absent HTTP '+missingAuth.status);
 noSuccess(await api('auth','/user','GET',a.token),'deleted Auth identity token');
 noSuccess(await api('auth','/token?grant_type=password','POST',undefined,{email:a.email,password:a.password}),'deleted account password');
 noSuccess(await api('auth','/token?grant_type=refresh_token','POST',undefined,{refresh_token:a.refresh}),'deleted account refresh');
 truth('SELECT NOT EXISTS(SELECT FROM auth.users WHERE id='+selectOwner(a)+') AND NOT EXISTS(SELECT FROM auth.sessions WHERE user_id='+selectOwner(a)+') AND NOT EXISTS(SELECT FROM auth.identities WHERE user_id='+selectOwner(a)+') AND NOT EXISTS(SELECT FROM auth.refresh_tokens WHERE user_id='+selectOwner(a)+') AND EXISTS(SELECT FROM auth.refresh_tokens WHERE user_id='+selectOwner(b)+');','independent auth and refresh rows absent, peer preserved');
 noSuccess(await read(a,0),'deleted stale JWT Storage read');
 noSuccess(await upload(a,5,late),'deleted stale JWT Storage write');
 truth("SELECT NOT EXISTS(SELECT FROM storage.objects WHERE name='"+name(a.owner,5)+"');",'deleted stale JWT metadata absent');
 check((await read(b,0)).bytes.equals(peerPayload)&&(await read(b,1)).bytes.equals(peerLate),'peer bytes still intact');
 ok(await api('auth','/user','GET',b.token),'peer still authenticates');
 check(fileCount()===2&&inventory(scope,lease).length===0,'independent post-Auth file and metadata integrity');
 truth("SELECT NOT EXISTS(SELECT FROM public.profiles WHERE id="+selectOwner(a)+") AND NOT EXISTS(SELECT FROM public.sermon_notes WHERE profile_id="+selectOwner(a)+") AND NOT EXISTS(SELECT FROM private.welcome_email_jobs WHERE user_id="+selectOwner(a)+") AND EXISTS(SELECT FROM public.profiles WHERE id="+selectOwner(b)+") AND EXISTS(SELECT FROM public.sermon_notes WHERE profile_id="+selectOwner(b)+") AND EXISTS(SELECT FROM private.welcome_email_jobs WHERE user_id="+selectOwner(b)+");",'source target absence and peer row preservation');
 pass('FULL_SOURCE_ACTUAL_HTTP_CLOSURE_SOURCE_ROWS_AND_PEER_PRESERVED_PASS');
 check(observe('observe_final',scope),'separate scoped final attestation');
 const final=await advanceClosure(scope,authority,authPort);
 check(final.status==='complete'&&authCalls===1,'only observer final state completes');
 check(JSON.stringify(closureResponse(final))===JSON.stringify({status:200,body:{ok:true}}),'legacy envelope success only after independent confirmation');
 receiptEquals(receiptSecret,'database_confirmation_only');
 receiptEquals(randomBytes(32),'receipt_unavailable');
 sql('UPDATE fixture.closure SET receipt_expires_at=clock_timestamp()-interval \'1 second\' WHERE owner='+selectOwner(a)+' AND cid='+quoted(cid)+';');
 receiptEquals(receiptSecret,'receipt_unavailable');
 pass('RECEIPT_DB_ONLY_INDEPENDENT_CONFIRMATION_EXPIRY_AND_LEGACY_SUCCESS_PASS');
 pass('real Auth identity/admin/password/refresh removal, SQL user/session/identity absence, peer account and byte-exact files preserved; observer-only completion');
 console.log('ACTUAL_API_E2E_PASS checks='+checks);
}catch(e){console.error('STOP '+stage+' — '+(e instanceof FixtureFailure?e.message:'unexpected fixture error; details withheld').replace(/[^a-zA-Z0-9 _:+-]/g,'').slice(0,180));process.exitCode=1;}finally{for(const h of activeSessions)h.stop();}
