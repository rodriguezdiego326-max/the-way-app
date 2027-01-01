import { spawnSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, writeFileSync, unlinkSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strictCompare, checked } from './recovery-diagnostics.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const envPath = join(root, '.fixture.env');
const project = 'solapath-core-recovery-20261231';
const label = 'com.docker.compose.project=' + project;
let stage = 'preflight', own = false, envCreated = false, passed = false, cleaned = false;
const env = { PATH:process.env.PATH, HOME:process.env.HOME, LANG:'C.UTF-8' };
let dockerConfig;
for (const key of ['FIXTURE_DB_PASSWORD','FIXTURE_JWT_SECRET','COMPOSE_FILE','COMPOSE_PROJECT_NAME','COMPOSE_PROFILES','COMPOSE_ENV_FILES']) delete env[key];
const invoke = (args, input) => {
  const res = spawnSync('docker', args, {cwd: root, env, input, encoding:'utf8', timeout: 360000, maxBuffer: 4*1024*1024, windowsHide:true});
  if (res.status !== 0 || res.error) {
    const match=(res.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/);
    if(match) console.log('POSTGRES_SQLSTATE: '+match[1]);
    const diagnostic=(res.stderr??'');
    if(args.includes('pg_restore')||args.includes('pg_dump'))console.log('NATIVE_LOGICAL_FAILURE_CATEGORY '+(/already exists/i.test(diagnostic)?'object_exists':/permission denied|must be owner|must be superuser/i.test(diagnostic)?'permission':/does not exist|not found/i.test(diagnostic)?'missing_dependency':/constraint|violates/i.test(diagnostic)?'constraint':/extension/i.test(diagnostic)?'extension':/no space/i.test(diagnostic)?'disk_space':'other'));
    throw new Error('docker command failed');
  }
  return res.stdout.trim();
};
const compose = (args, input) => invoke(['compose','-p',project,'--project-directory',root,'--env-file',envPath,'-f',join(root,'compose.yaml'),...args],input);
const requirePass = (yes) => { if (!yes) throw new Error('assertion failed'); };
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const images = {
  db: 'public.ecr.aws/supabase/postgres:17.12.0.012@sha256:407e2a430da86b95e9bd135dc2fab113265a6074d9c64b20e4f098829c98f626',
  auth: 'ghcr.io/supabase/gotrue:v2.200.0@sha256:b782026e322b3a6926c36cf2037b3d68e2a821f76e0c3fc5548d9cef47f395dd',
  rest: 'ghcr.io/postgrest/postgrest:v16.8@sha256:5098cf05ce4a0fbbccff855f8d3c05238187db1698267e5d8af0281e24533337'
};
const AUTH='http://auth:9999', REST='http://rest:3000';
const sha256 = b => createHash('sha256').update(b).digest('hex');
const read = p => readFileSync(join(root,p));
function verifyManifest() {
  const expected = read('MANIFEST.sha256').toString('utf8').trim().split(/\r?\n/);
  const list = new Map();
  for (const line of expected) {
    const m=line.match(/^([a-f0-9]{64})  ([a-zA-Z0-9._/-]+)$/);
    requirePass(m && !m[2].includes('..') && !list.has(m[2]));
    requirePass(sha256(read(m[2]))===m[1]); list.set(m[2],m[1]);
  }
  const scope=JSON.parse(read('scope.json'));
  for(const f of scope.files) requirePass(sha256(read('moderation/'+f.path.split('/').at(-1)))===f.sha256);
  const migrations = readdirSync(join(root,'migrations')).sort();
  requirePass(migrations.length===126 && migrations.every(f=>list.has('migrations/'+f)));
  return migrations;
}
function checkIsolation(services) {
  const networks = invoke(['network','ls','--filter','label='+label,'-q']).split(/\r?\n/).filter(Boolean);
  requirePass(networks.length===1);
  const net = JSON.parse(invoke(['network','inspect',networks[0]]))[0];
  requirePass(net.Internal===true && net.Driver==='bridge' && net.Labels['com.docker.compose.project']===project);
  const expectedIds=[];
  for (const s of services) {
    const id=compose(['ps','-q',s]);
    requirePass(/^[a-f0-9]+$/i.test(id));
    const o=JSON.parse(invoke(['inspect',id]))[0];
    expectedIds.push(o.Id);
    requirePass(o.State.Running && o.Config.Image===images[s] && o.Config.Labels['com.docker.compose.project']===project);
    requirePass(!o.HostConfig.Privileged && o.HostConfig.NetworkMode!=='host' && !o.HostConfig.PublishAllPorts);
    requirePass(Object.keys(o.NetworkSettings.Networks).length===1 && Object.values(o.NetworkSettings.Networks)[0].NetworkID===net.Id);
    requirePass(Object.values(o.NetworkSettings.Ports??{}).every(v=>v===null || v.length===0));
    requirePass(Object.keys(o.HostConfig.PortBindings??{}).length===0);
    requirePass(!(o.Mounts??[]).some(m=>/docker\.sock/i.test(m.Source)||/docker\.sock/i.test(m.Destination)));
  }
  requirePass(JSON.stringify(Object.keys(net.Containers??{}).sort())===JSON.stringify(expectedIds.sort()));
}
function psql(input, role='postgres', db='postgres') {
  return compose(['exec','-T','db','psql','-X','-U',role,'-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-qAt','-f','-'],input);
}
function call(base,path,{method='GET',body,token,prefer}={}) {
  requirePass([AUTH,REST].includes(base) && path.startsWith('/') && !path.startsWith('//'));
  const cfg = ['url = '+JSON.stringify(base+path),'request = '+JSON.stringify(method),'header = "Accept: application/json"'];
  if(body!==undefined) cfg.push('header = "Content-Type: application/json"','data = '+JSON.stringify(JSON.stringify(body)));
  if(token) cfg.push('header = '+JSON.stringify('Authorization: Bearer '+token));
  if(prefer) cfg.push('header = '+JSON.stringify('Prefer: '+prefer));
  const out=compose(['exec','-T','db','curl','-q','--silent','--show-error','--max-time','15','--noproxy','*','--proto','=http','--write-out','\n%{http_code}','--config','-'],cfg.join('\n')+'\n');
  const m=out.match(/\n(\d{3})$/);
  // Empty response body may trim to only the code.
  if(!m) {requirePass(/^\d{3}$/.test(out));return {status:Number(out),json:null};}
  let json=null;
  try{json=JSON.parse(out.slice(0,m.index));}catch{}
  return {status:Number(m[1]),json};
}
function account(admin) {
  const email='fixture-'+randomUUID()+'@example.com', password=randomBytes(24).toString('hex')+'aA1!';
  const s=admin ? call(AUTH,'/admin/users',{method:'POST',token:admin,body:{email,password,email_confirm:true}}) : call(AUTH,'/signup',{method:'POST',body:{email,password}});
  requirePass([200,201].includes(s.status));
  const o=login({email,password});
  return {...o,email,password};
}
function login({email,password}) {
  const r=call(AUTH,'/token?grant_type=password',{method:'POST',body:{email,password}});
  requirePass(r.status===200 && typeof r.json?.access_token==='string');
  const token=r.json.access_token, u=call(AUTH,'/user',{token});
  requirePass(u.status===200 && u.json?.email===email && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(u.json?.id??''));
  return {id:u.json.id,token};
}
function staffToken(secret) {
  // Synthetic fixture server role only; no live service key, no real moderator credential.
  const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned=part({alg:'HS256',typ:'JWT'})+'.'+part({role:'service_role',aud:'authenticated',iss:AUTH,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+900});
  return unsigned+'.'+createHmac('sha256',secret).update(unsigned).digest('base64url');
}
const rows=(r)=>{requirePass(r.status===200 && Array.isArray(r.json));return r.json;};
const rpc=(name,body,token)=>call(REST,'/rpc/'+name,{method:'POST',body,token});
const mutation=(path,method,body,token)=>call(REST,path,{method,body,token,prefer:'return=representation'});
const denied=(r,msg)=>requirePass([400,401,403,404].includes(r.status) && r.json?.message===msg);
const inaccessible=r=>requirePass([401,403,404].includes(r.status) && ['42501','PGRST205','PGRST202','PGRST301','PGRST303'].includes(r.json?.code));
const findRow=(tok,id)=>rows(call(REST,'/shared_prayers?select=id&id=eq.'+id,{token:tok}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const scope=JSON.parse(read('scope.json'));
const initial=scope.relation_refs.filter(t=>!scope.new_tables.includes(t)).sort();
const existing=['public.get_circle_member_summaries','public.get_family_account_summaries','public.get_prayer_acknowledgement_counts','public.owner_portal_access','public.push_claim_activity'].sort();
const clients=['block_reported_writer','block_shared_writer','clear_personal_block','community_access_allowed','is_safety_reviewer','list_personal_blocks','my_circle_blocks','my_community_report_status','owner_community_page','owner_review_community_report','record_safety_check','report_shared_item','reported_block_state','set_circle_block'];
const key=x=>x.schema+'.'+x.name;
const catalogSelect=read('scope-catalog.sql').toString().trim().replace(/;$/,'');
const body=read('atomic-body.sql.txt').toString();
const prefix="SET search_path=pg_catalog,public; ";
let jwtSecret;
const exact=(x,y)=>requirePass(JSON.stringify(x)===JSON.stringify(y));
const mark=s=>console.log('PASS '+s);
const sql=q=>psql(prefix+q);
const parse=q=>JSON.parse(sql(q));
const catalog=()=>parse(catalogSelect+';');
const digest=()=>sql("SELECT md5(metadata::text) FROM ("+catalogSelect+") q;");
function structure(cat,installed){
  exact(cat.relations.map(key).sort(),(installed?scope.relation_refs:initial).slice().sort());
  exact(cat.functions.map(key).sort(),(installed?scope.function_names:existing).slice().sort());
  const rel=new Map(cat.relations.map(r=>[key(r),r]));
  for(const [t,fs] of Object.entries(scope.tracked_columns))for(const f of fs)requirePass(rel.get(t).columns.some(c=>c.name===f));
  for(const [field,pairs] of [['triggers',scope.new_triggers],['policies',scope.new_policies],['indexes',scope.new_indexes]])for(const [n,t] of pairs)requirePass(Boolean(rel.get(t)?.[field].some(x=>x.name===n))===installed);
  if(installed){
    const selected=cat.functions.filter(x=>x.schema==='public'&&clients.includes(x.name));
    requirePass(cat.functions.every(f=>!f.anon));requirePass(selected.length===14&&selected.every(f=>f.authenticated&&f.definer));
    requirePass(scope.new_tables.every(t=>rel.get(t).rls));
    for(const f of cat.functions.filter(f=>!existing.includes(key(f))))requirePass(f.service===(f.name==='set_community_service_restriction'));
  }
}
const dataSQL="SELECT jsonb_object_agg(name, val) FROM ("+initial.map(t=>`SELECT '${t}' name,jsonb_build_array(count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'' ORDER BY to_jsonb(x)::text),''))) val FROM ${t} x`).join(' UNION ALL ')+") data;";
const data=()=>parse(dataSQL);
const oidSQL="SELECT jsonb_build_object('relations',(SELECT jsonb_agg(jsonb_build_array(n.nspname||'.'||c.relname,c.oid::text) ORDER BY n.nspname,c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname IN ("+scope.relation_refs.map(x=>"'"+x+"'").join(',')+")),'functions',(SELECT jsonb_agg(jsonb_build_array(n.nspname||'.'||p.proname,p.oid::text) ORDER BY n.nspname,p.proname,p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname IN ("+scope.function_names.map(x=>"'"+x+"'").join(',')+")));";
const full=()=>({cat:catalog(),oids:parse(oidSQL),data:data()});
const lockTables=[...new Set([...scope.new_triggers,...scope.new_policies].map(x=>x[1]).filter(t=>!scope.new_tables.includes(t)))].sort();
function checkPermissions(db='postgres'){
  const tbls=scope.new_tables.map(x=>"'"+x+"'").join(',');
  requirePass(logicalSql(db,`SELECT count(*) FROM unnest(ARRAY[${tbls}]) t CROSS JOIN unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p WHERE has_table_privilege(r,t,p);`)==='0');
  requirePass(logicalSql(db,`SELECT count(*) FROM unnest(ARRAY[${tbls}]) t CROSS JOIN unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege(r,t,p);`)==='0');
}
function expectSqlFailure(input,marker){
  const args=['compose','-p',project,'--project-directory',root,'--env-file',envPath,'-f',join(root,'compose.yaml'),'exec','-T','db','psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-qAt','-f','-'];
  const r=spawnSync('docker',args,{cwd:root,env,input,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
  requirePass(r.status===3&&!r.error&&(r.stderr??'').includes(marker));
}
function claim(token,person,aal){
  const [h,p,s]=token.split('.');requirePass(h&&p&&s);
  const header=JSON.parse(Buffer.from(h,'base64url')), claims=JSON.parse(Buffer.from(p,'base64url'));
  const sig=Buffer.from(s,'base64url'), want=createHmac('sha256',jwtSecret).update(h+'.'+p).digest();
  requirePass(header.alg==='HS256'&&sig.length===want.length&&timingSafeEqual(sig,want)&&claims.role==='authenticated'&&claims.sub===person.id&&claims.aal===aal&&claims.exp>Math.floor(Date.now()/1000));
  requirePass(call(AUTH,'/user',{token}).json?.id===person.id);
}
function totp(secret,seconds=Date.now()/1000){
  let bits=0,v=0;const bytes=[];for(const c of secret.toUpperCase().replace(/=+$/,'')){let n='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);requirePass(n>=0);v=(v<<5)|n;bits+=5;if(bits>=8){bytes.push((v>>>(bits-8))&255);bits-=8;}}
  const t=Buffer.alloc(8);t.writeBigUInt64BE(BigInt(Math.floor(seconds/30)));
  const h=createHmac('sha1',Buffer.from(bytes)).update(t).digest();const off=h[19]&15;return String((h.readUInt32BE(off)&0x7fffffff)%1000000).padStart(6,'0');
}
async function mfa(person,token){
  const e=call(AUTH,'/factors',{method:'POST',token,body:{friendly_name:'Synthetic',factor_type:'totp',issuer:'SOLAPATH fixture'}});
  requirePass(e.status===200&&typeof e.json?.id==='string'&&typeof e.json?.totp?.secret==='string');
  if(Date.now()%30000>24000)await sleep(31000-Date.now()%30000);
  const f=e.json.id;
  const ch=call(AUTH,'/factors/'+f+'/challenge',{method:'POST',token,body:{}});
  requirePass(ch.status===200&&typeof ch.json?.id==='string');
  const v=call(AUTH,'/factors/'+f+'/verify',{method:'POST',token,body:{challenge_id:ch.json.id,code:totp(e.json.totp.secret)}});
  requirePass(v.status===200&&typeof v.json?.access_token==='string');
  claim(v.json.access_token,person,'aal2');return v.json.access_token;
}
const expectedFail=(r,regex)=>requirePass([400,401,403,404].includes(r.status)&&regex.test(r.json?.message??''));
const ok=(r)=>{requirePass(r.status===200);return r.json;};
const lookup=(t,tbl,id)=>rows(call(REST,'/'+tbl+'?select=id&id=eq.'+id,{token:t}));
const labels=()=>['ps','volume','network'].every(s=>invoke(s==='ps'?['ps','-a','--filter','label='+label,'-q']:[s,'ls','--filter','label='+label,'-q'])==='');
const depSelect=read('dependency-catalog.sql').toString().trim().replace(/;$/,'');
const depDigest=()=>sql("SELECT md5((metadata-'settings')::text) FROM ("+depSelect+") q;");
const logicalDataSQL=(installed)=>"SELECT jsonb_object_agg(name,val) FROM ("+(installed?scope.relation_refs:initial).slice().sort().map(t=>`SELECT '${t}' name,jsonb_build_array(count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'' ORDER BY to_jsonb(x)::text),''))) val FROM ${t} x`).join(' UNION ALL ')+") data;";
const logicalSql=(db,q)=>psql(prefix+q,'postgres',db);
const logicalJSON=(db,q)=>JSON.parse(logicalSql(db,q));
const logicalFingerprint=(db,installed)=>({
  catalog:logicalJSON(db,catalogSelect+';'),
  data:logicalJSON(db,logicalDataSQL(installed)),
});
function normalizeAcl(x){
  // ACL order is not semantic after logical restore. Compare every ACL entry, never ignore ACL content.
  if(Array.isArray(x))return x.map(normalizeAcl);
  if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,k==='acl'&&typeof v==='string'&&v.startsWith('{')?'{'+v.slice(1,-1).split(',').sort().join(',')+'}':normalizeAcl(v)]));
  return x;
}
function compareLogical(expected,actual){
  // The original comparison was a generic assertion. Report first structural
  // mismatch location, without returning catalog values or fixture records.
  strictCompare(normalizeAcl(expected.catalog),normalizeAcl(actual.catalog),'LOGICAL_CATALOG_EXACT');
  strictCompare(expected.data,actual.data,'LOGICAL_SCOPED_DATA_EXACT');
}
const backups=new Map();
const localDumpDir='/tmp/solapath-native-recovery';
function snapshot(name){
  requirePass(['baseline','latest'].includes(name)&&!backups.has(name));
  const file=localDumpDir+'/'+name+'.dump';
  requirePass(sql("SELECT count(*) FROM pg_subscription;")==='0');
  requirePass(sql("SELECT count(*) FROM pg_foreign_server;")==='0');
  requirePass(sql("SELECT count(*) FROM pg_extension WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink');")==='0');
  requirePass(sql("SELECT count(*) FROM vault.decrypted_secrets WHERE decrypted_secret IS NOT NULL;")==='0');
  compose(['exec','-T','db','pg_dump','-U','supabase_admin','-d','postgres','--format=custom','--no-password','--file='+file]);
  const sum=compose(['exec','-T','db','sha256sum',file]).split(/\s+/)[0];
  const size=Number(compose(['exec','-T','db','stat','-c','%s',file]));
  requirePass(/^[a-f0-9]{64}$/.test(sum)&&size>0&&size<100*1024*1024);
  const listing=compose(['exec','-T','db','pg_restore','--list',file]);
  requirePass(/TABLE DATA auth users /m.test(listing)&&/TABLE DATA public profiles /m.test(listing)&&/TABLE DATA public shared_prayers /m.test(listing));
  if(name==='latest')requirePass(/TABLE DATA public community_abuse_reports /m.test(listing)&&/TABLE DATA private safety_events /m.test(listing)&&/TABLE DATA private community_service_restrictions /m.test(listing));
  backups.set(name,{file,sum,size});
  console.log('NATIVE_SYNTHETIC_LOGICAL_BACKUP '+name+' bytes='+size+' sha256='+sum);
}
function restoreSnapshot(name,db){
  checked(['baseline','latest'].includes(name)&&['solapath_recovery_baseline','solapath_recovery_latest'].includes(db),'RESTORE_EXACT_SCOPE');
  checked((name==='baseline'&&db==='solapath_recovery_baseline')||(name==='latest'&&db==='solapath_recovery_latest'),'RESTORE_NAME_PAIR');
  const b=backups.get(name);checked(Boolean(b),'RESTORE_BACKUP_PRESENT');
  stage='restore '+name+' verify original checksum';
  const actual=compose(['exec','-T','db','sha256sum',b.file]).split(/\s+/)[0];
  checked(actual===b.sum,'RESTORE_CHECKSUM_MATCH');
  stage='restore '+name+' verify isolated fresh destination';
  checked(sql("SELECT count(*) FROM pg_database WHERE datname='"+db+"';")==='0','RESTORE_DESTINATION_ABSENT');
  stage='restore '+name+' create exact template0 destination';
  psql("CREATE DATABASE "+db+" OWNER postgres TEMPLATE template0;",'supabase_admin');
  checked(sql("SELECT count(*) FROM pg_database WHERE datname='"+db+"' AND pg_get_userbyid(datdba)='postgres' AND datallowconn;")==='1','RESTORE_FRESH_DESTINATION_CREATED');
  stage='restore '+name+' set isolated database search path';
  psql("ALTER DATABASE "+db+" SET search_path TO public,extensions;",'supabase_admin');
  stage='restore '+name+' native pg_restore single transaction';
  compose(['exec','-T','db','pg_restore','-U','supabase_admin','--no-password','--exit-on-error','--single-transaction','--dbname='+db,b.file]);
  mark('NATIVE_PG_RESTORE_COMMAND_SUCCEEDED_'+name.toUpperCase());
  stage='restore '+name+' verify version';
  checked(logicalSql(db,"SELECT current_setting('server_version_num');")==='170012','RESTORE_ENGINE_VERSION');
  stage='restore '+name+' verify no active scheduler rows';
  checked(logicalSql(db,"SELECT count(*) FROM cron.job WHERE active;")==='0','RESTORE_NO_ACTIVE_CRON');
  stage='restore '+name+' verify no subscriptions';
  checked(logicalSql(db,"SELECT count(*) FROM pg_subscription;")==='0','RESTORE_NO_SUBSCRIPTIONS');
  stage='restore '+name+' verify no provider secret values';
  checked(logicalSql(db,"SELECT count(*) FROM vault.decrypted_secrets WHERE decrypted_secret IS NOT NULL;")==='0','RESTORE_NO_DECRYPTED_SECRETS');
}
function trialArgs(db='postgres'){
 return ['compose','-p',project,'--project-directory',root,'--env-file',envPath,'-f',join(root,'compose.yaml'),'exec','-T','db','psql','-X','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-qAt','-f','-'];
}
function failedNative(input,marker,requireStdout){
 const r=spawnSync('docker',trialArgs(),{cwd:root,env,input,encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024});
 requirePass(r.status!==null&&r.status!==0&&!r.error&&marker.test(r.stderr??''));
 if(requireStdout)requirePass((r.stdout??'').includes(requireStdout));
}
async function openHolder(name,sqlText){
 requirePass(/^solapath_fixture_[a-z_]+$/.test(name));
 const child=spawn('docker',trialArgs(),{cwd:root,env,stdio:['pipe','pipe','pipe']});
 let output='',exit=null;
 child.stdout.on('data',b=>{output+=b.toString();});
 child.stderr.on('data',b=>{if(output.length<8192)output+=b.toString();});
 child.stdin.on('error',()=>{});
 const ended=new Promise(resolve=>{child.once('exit',(code,signal)=>{exit={code,signal};resolve(exit);});child.once('error',()=>{exit={error:true};resolve(exit);});});
 const ready='SOLAPATH_HOLDER_READY';
 child.stdin.write("SET application_name='"+name+"'; BEGIN; SET LOCAL transaction_timeout='20s'; SET LOCAL idle_in_transaction_session_timeout='15s'; "+sqlText+"; SELECT '"+ready+"';\n");
 let pid=null;
 try{
  for(let i=0;i<40;i++){
   await sleep(125);
   if(exit)throw new Error('holder exited before readiness');
   const value=sql("SELECT pid FROM pg_stat_activity WHERE datname='postgres' AND application_name='"+name+"' AND state='idle in transaction' AND xact_start IS NOT NULL AND query LIKE '%SOLAPATH_HOLDER_READY%';");
   if(/^\d+$/.test(value)){pid=Number(value);break;}
  }
  requirePass(pid!==null);
  return {child,ended,pid,name};
 }catch(e){child.stdin.end('ROLLBACK;\n');child.kill();throw e;}
}
async function releaseHolder(h,{terminate=false}={}){
 try{
  if(terminate){
   requirePass(sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid="+h.pid+" AND application_name='"+h.name+"' AND datname='postgres';")==='t');
   h.child.stdin.end();
  }else h.child.stdin.end('ROLLBACK;\n');
  const result=await Promise.race([h.ended,sleep(4000).then(()=>null)]);
  requirePass(result!==null);if(!terminate)requirePass(result.code===0);
  requirePass(sql("SELECT count(*) FROM pg_stat_activity WHERE pid="+h.pid+" AND application_name='"+h.name+"';")==='0');
 }finally{if(h.child.exitCode===null)h.child.kill();}
}
async function nativeContention(begin,guard,base,baseDep){
 const specs=[
  {name:'solapath_fixture_advisory_holder',hold:"SELECT pg_advisory_xact_lock(hashtextextended('solapath-core-moderation-first-install',721401))",check:"locktype='advisory' AND granted",marker:/55P03:.*advisory_lock_unavailable/},
  {name:'solapath_fixture_auth_holder',hold:'LOCK TABLE ONLY auth.users IN ROW EXCLUSIVE MODE',check:"relation='auth.users'::regclass AND mode='RowExclusiveLock' AND granted",marker:/55P03:/},
  {name:'solapath_fixture_target_holder',hold:'LOCK TABLE ONLY public.profiles IN ACCESS SHARE MODE',check:"relation='public.profiles'::regclass AND mode='AccessShareLock' AND granted",marker:/55P03:/}
 ];
 for(const spec of specs){
  const h=await openHolder(spec.name,spec.hold);
  try{
   requirePass(sql("SELECT count(*) FROM pg_locks WHERE pid="+h.pid+" AND "+spec.check+";")==='1');
   const t=Date.now();failedNative("SET application_name='solapath_fixture_contender';"+begin+guard+body+'COMMIT;',spec.marker);
   requirePass(Date.now()-t<5000);
   requirePass(sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='solapath_fixture_contender';")==='0');
   requirePass(sql("SELECT count(*) FROM pg_stat_activity WHERE pid="+h.pid+" AND application_name='"+spec.name+"' AND state='idle in transaction';")==='1');
  }finally{await releaseHolder(h);}
  exact(full(),base);requirePass(depDigest()===baseDep);
  mark('NATIVE_INDEPENDENT_'+spec.name.replace('solapath_fixture_','').toUpperCase()+'_IMMEDIATE_REJECTION_ROLLBACK_EXACT');
 }
}

if(process.argv.includes('--preflight')){
  requirePass(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',59)==='287082');
  const parts=scope.files.map(f=>{const b=read('moderation/'+f.path.split('/').at(-1));requirePass(sha256(b)===f.sha256);const m=b.toString().match(/^((?:--[^\n]*\n|\s)*)BEGIN;\s*\n([\s\S]*)\nCOMMIT;\s*$/);requirePass(m);return '-- BEGIN SOURCE '+f.path.split('/').at(-1)+' SHA256 '+f.sha256+'\n'+m[1]+m[2]+'\n-- END SOURCE '+f.path.split('/').at(-1)+'\n';});
  requirePass(body==='-- REVIEW ONLY - no execution or deployment authority. No transaction control here.\n'+parts.join('\n'));
  verifyManifest();mark('OFFLINE_MANIFEST_ATOMIC_ASSEMBLY_RFC_TOTP');process.exit(0);
}
try{
  stage='manifest and Linux runner admission';
  requirePass(process.platform==='linux'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_OS==='Linux'&&process.env.GITHUB_REPOSITORY==='rodriguezdiego326-max/the-way-app'&&process.env.GITHUB_REF==='refs/heads/codex/core-native-moderation-20261231'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&process.env.GITHUB_EVENT_NAME==='push'&&!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT&&!process.env.RUNNER_DEBUG);
  const migrationFiles=verifyManifest();
  requirePass(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',59)==='287082');
  mark('MANIFEST_126_MIGRATIONS_NINE_REVIEWED_COMPONENTS');
  stage='anonymous public images and fresh resources';
  dockerConfig=mkdtempSync(join(tmpdir(),'solapath-docker-'));env.DOCKER_CONFIG=dockerConfig;
  requirePass(invoke(['context','show'])==='default'&&invoke(['info','--format','{{.OSType}}'])==='linux'&&!existsSync(envPath)&&labels());
  for(const [service,img] of Object.entries(images)){
    stage='anonymous public image pull '+service;
    console.log('IMAGE_PULL_BEGIN '+service+' '+img);
    const pulled=spawnSync('docker',['pull','--platform','linux/amd64',img],{cwd:root,env,encoding:'utf8',timeout:360000,maxBuffer:4*1024*1024});
    if(pulled.status!==0||pulled.error){
      const msg=(pulled.stderr??'')+' '+(pulled.stdout??'');
      const category=pulled.error?.code==='ETIMEDOUT'?'timeout':/manifest unknown|not found|no matching manifest/i.test(msg)?'manifest_unavailable':/toomanyrequests|rate limit|429/i.test(msg)?'rate_limited':/unauthorized|denied|403|401/i.test(msg)?'registry_denied':/TLS|certificate|connection|network|DNS/i.test(msg)?'transport':/no space left/i.test(msg)?'disk_space':'other';
      console.log('IMAGE_PULL_FAILURE '+service+' '+category);
      throw new Error('public image pull failed');
    }
    stage='pinned image identity and architecture '+service;
    const o=JSON.parse(invoke(['image','inspect',img]))[0];
    const expected=img.replace(/:[^/:@]+@sha256:/,'@sha256:');
    requirePass(o.Os==='linux'&&o.Architecture==='amd64'&&o.RepoDigests?.includes(expected));
    console.log('PUBLIC_IMAGE '+service+' '+expected);
  }
  jwtSecret=randomBytes(48).toString('hex');
  writeFileSync(envPath,'FIXTURE_DB_PASSWORD='+randomBytes(32).toString('hex')+'\nFIXTURE_JWT_SECRET='+jwtSecret+'\n',{flag:'wx',mode:0o600});envCreated=true;
  stage='compose private configuration';
  const cfg=JSON.parse(compose(['config','--format','json']));
  requirePass(Object.keys(cfg.services).sort().join(',')==='auth,db,rest'&&Object.keys(cfg.networks).join(',')==='default'&&cfg.networks.default.internal===true&&!cfg.networks.default.external);
  for(const [s,img] of Object.entries(images)){const v=cfg.services[s];requirePass(v.image===img&&!v.build&&!v.privileged&&!v.network_mode&&v.pull_policy==='never'&&(v.ports??[]).length===0&&Object.keys(v.networks??{}).join(',')==='default');requirePass(s==='db'?(v.volumes??[]).length===2:(v.volumes??[]).length===0);}
  own=true;
  stage='start internal database and Auth';
  compose(['up','-d','--pull','never','--no-build','--wait','--wait-timeout','180','db','auth']);checkIsolation(['db','auth']);
  requirePass(sql("SELECT current_setting('server_version_num');")==='170012');
  mark('NATIVE_POSTGRES_17_12_INTERNAL_NETWORK_ZERO_PUBLISHED_PORTS');
  stage='three genuine initial synthetic accounts';
  const a=account(),b=account(),c=account();
  requirePass(new Set([a.id,b.id,c.id]).size===3);
  for(const person of [a,b,c])claim(person.token,person,'aal1');
  mark('REAL_AUTH_SIGNIN_THREE_DISTINCT_SIGNED_SYNTHETIC_USERS');
  stage='source schema admission';psql(read('platform-admission.sql'),'supabase_admin');
  for(const [i,f] of migrationFiles.entries()){stage='replay '+(i+1)+'/126 '+f;psql(read('migrations/'+f));if((i+1)%20===0||i===125)console.log('SOURCE_REPLAY_PROGRESS '+(i+1)+'/126');}
  stage='source replay postconditions';psql(read('after-replay.sql'));mark('FULL_NATIVE_SOURCE_REPLAY_126');
  stage='seed exact synthetic application and historical fixtures';
  const d=account(staffToken(jwtSecret)),circle=randomUUID(),legacy=randomUUID();
  requirePass(new Set([a.id,b.id,c.id,d.id]).size===4);claim(d.token,d,'aal1');
  psql(`BEGIN; SET LOCAL request.jwt.claims='{"role":"service_role"}'; SET LOCAL request.jwt.claim.role='service_role';
  INSERT INTO public.profiles(id,display_name) VALUES ${[a,b,c,d].map((p,i)=>"('"+p.id+"','Fixture "+i+"')").join(',')};
  INSERT INTO public.circles(id,name,owner_profile_id,privacy) VALUES ('${circle}','Fixture circle','${a.id}','PRIVATE');
  INSERT INTO public.circle_members(circle_id,profile_id,role) VALUES ('${circle}','${a.id}','OWNER'),('${circle}','${b.id}','MEMBER');
  INSERT INTO private.app_admins(profile_id,role) VALUES ('${c.id}','APP_OWNER');
  INSERT INTO public.shared_reflections(id,profile_id,circle_id,body,visibility) VALUES ('${legacy}','${a.id}','${circle}','Historical synthetic content','circle'); COMMIT;`);
  stage='stop synthetic Auth during backup';compose(['stop','auth']);
  stage='synthetic Auth FK-lock privilege';psql("GRANT MAINTAIN ON auth.users TO postgres;",'supabase_admin');
  requirePass(sql("SELECT has_table_privilege('postgres','auth.users','MAINTAIN') AND has_column_privilege('postgres','auth.users','id','REFERENCES');")==='t');
  stage='native baseline fingerprints';const base=full();structure(base.cat,false);const md=digest(), baseDep=depDigest();
  requirePass(/^[a-f0-9]{32}$/.test(baseDep));
  requirePass(lockTables.length===33);
  const beforeLogical=logicalFingerprint('postgres',false);
  requirePass(/^[a-f0-9]{32}$/.test(md));mark('BASELINE_38_RELATIONS_FIVE_ROUTINES_AND_DATA_DIGESTS');
  const begin="BEGIN; SET LOCAL search_path=pg_catalog,public; SET LOCAL transaction_timeout='60s'; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='1s'; SET LOCAL idle_in_transaction_session_timeout='10s'; DO $$ BEGIN IF NOT pg_try_advisory_xact_lock(hashtextextended('solapath-core-moderation-first-install',721401)) THEN RAISE EXCEPTION 'advisory_lock_unavailable' USING ERRCODE='55P03'; END IF; END $$; LOCK TABLE ONLY auth.users IN SHARE ROW EXCLUSIVE MODE NOWAIT; LOCK TABLE "+lockTables.map(t=>'ONLY '+t).join(',')+" IN ACCESS EXCLUSIVE MODE NOWAIT;";
  const verifyLocks=`DO $$ BEGIN IF (SELECT count(*) FROM pg_locks l JOIN pg_class c ON c.oid=l.relation JOIN pg_namespace n ON n.oid=c.relnamespace WHERE l.pid=pg_backend_pid() AND l.granted AND l.mode='AccessExclusiveLock' AND n.nspname||'.'||c.relname IN (${lockTables.map(t=>"'"+t+"'").join(',')}))<>33 OR NOT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND relation='auth.users'::regclass AND mode='ShareRowExclusiveLock' AND granted) OR current_setting('transaction_timeout')<>'1min' OR current_setting('statement_timeout')<>'30s' OR current_setting('lock_timeout')<>'1s' OR current_setting('idle_in_transaction_session_timeout')<>'10s' OR current_setting('session_replication_role')<>'origin' THEN RAISE EXCEPTION 'native_lock_or_timeout_mismatch'; END IF; END $$;`;

  const guard=`DO $native_guard$ BEGIN IF current_setting('server_version_num')<>'170012' OR (SELECT count(*) FROM auth.users)<>4 OR EXISTS(SELECT 1 FROM auth.users WHERE id NOT IN (${[a,b,c,d].map(p=>"'"+p.id+"'").join(',')}) OR email NOT LIKE 'fixture-%@example.com') THEN RAISE EXCEPTION 'exact_native_synthetic_fixture_required'; END IF; IF (SELECT md5(metadata::text) FROM (${catalogSelect}) q)<>'${md}' THEN RAISE EXCEPTION 'exact_local_catalog_required'; END IF; IF (SELECT md5((metadata-'settings')::text) FROM (${depSelect}) d)<>'${baseDep}' THEN RAISE EXCEPTION 'supplemental_dependency_mismatch'; END IF; END $native_guard$;`;
  const post=`DO $native_post$ DECLARE j jsonb; BEGIN SELECT metadata INTO j FROM (${catalogSelect}) q; IF jsonb_array_length(j->'relations')<>45 OR jsonb_array_length(j->'functions')<>38 OR EXISTS (SELECT 1 FROM jsonb_array_elements(j->'functions') v WHERE (v->>'anon')::boolean) THEN RAISE EXCEPTION 'postinstall_catalog_mismatch'; END IF; END $native_post$;`;
  stage='independent native contention';await nativeContention(begin,guard,base,baseDep);
  stage='real transaction timeout';failedNative("SET application_name='solapath_fixture_timeout'; BEGIN; SET LOCAL transaction_timeout='1s'; SET LOCAL statement_timeout='5s'; CREATE TABLE private.fixture_deadline_marker(id int); SELECT 'DEADLINE_WRITE_STAGED'; SELECT pg_sleep(3); COMMIT;",/terminating connection due to transaction timeout/i,'DEADLINE_WRITE_STAGED');
  requirePass(sql("SELECT to_regclass('private.fixture_deadline_marker') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='solapath_fixture_timeout');")==='t');exact(full(),base);requirePass(depDigest()===baseDep);mark('NATIVE_TRANSACTION_TIMEOUT_TERMINATED_PRECOMMIT_AND_ROLLED_BACK');
  stage='real precommit connection termination';const disconnected=await openHolder('solapath_fixture_disconnect','CREATE TABLE private.fixture_disconnect_marker(id int)');
  await releaseHolder(disconnected,{terminate:true});
  requirePass(sql("SELECT to_regclass('private.fixture_disconnect_marker') IS NULL;")==='t');exact(full(),base);requirePass(depDigest()===baseDep);mark('NATIVE_TERMINATED_PRECOMMIT_SESSION_ROLLBACK_EXACT');
  stage='supplemental inbound dependency drift';expectSqlFailure(begin+"CREATE TABLE public.fixture_external_fk(id uuid PRIMARY KEY,profile_id uuid REFERENCES public.profiles(id));"+guard+body+'COMMIT;','supplemental_dependency_mismatch');exact(full(),base);requirePass(depDigest()===baseDep);mark('NATIVE_OUT_OF_SCOPE_INBOUND_FK_DRIFT_REJECTED');
  stage='checked bounded lock set';sql(begin+verifyLocks+guard+'ROLLBACK;');exact(full(),base);mark('NATIVE_34_EXPLICIT_LOCKS_AND_FOUR_TIMEOUTS_OBSERVED');
  stage='wrong catalog drift rollback';expectSqlFailure(begin+'GRANT EXECUTE ON FUNCTION public.push_claim_activity(uuid) TO anon;'+guard+body+'COMMIT;','exact_local_catalog_required');exact(full(),base);mark('ACL_DRIFT_REJECTED_AND_ROLLED_BACK');
  stage='collision rollback';expectSqlFailure(begin+'CREATE TABLE private.safety_checks(id int);'+guard+body+'COMMIT;','exact_local_catalog_required');exact(full(),base);mark('PARTIAL_INSTALL_COLLISION_REJECTED_AND_ROLLED_BACK');
  stage='intentional late failure';expectSqlFailure(begin+guard+body+post+"DO $$ BEGIN RAISE EXCEPTION 'intentional_native_late_failure'; END $$; COMMIT;",'intentional_native_late_failure');exact(full(),base);mark('LATE_FAILURE_ROLLBACK_CATALOG_OIDS_DATA_EXACT');
  stage='successful full explicit rollback';sql(begin+guard+body+post+'ROLLBACK;');exact(full(),base);mark('SUCCESS_ROLLBACK_CATALOG_OIDS_DATA_EXACT');
  // The isolated no-commit contention/rollback checks are independent of
  // recovery. Do them first so evidence remains useful even if restore fails.
  // No migration commit is attempted before this entire recovery gate passes.
  stage='source baseline exact after contention and rollback';exact(full(),base);requirePass(depDigest()===baseDep);
  stage='native baseline dump';compose(['exec','-T','db','mkdir','-m','700',localDumpDir]);
  snapshot('baseline');restoreSnapshot('baseline','solapath_recovery_baseline');
  stage='native baseline restored catalog/data fingerprint';
  compareLogical(beforeLogical,logicalFingerprint('solapath_recovery_baseline',false));
  stage='native baseline restored structural scope';
  structure(logicalJSON('solapath_recovery_baseline',catalogSelect+';'),false);
  mark('NATIVE_PG_DUMP_PG_RESTORE_BASELINE_38_RELATIONS_5_ROUTINES_DATA_ACL_MATCH');
  stage='native baseline source unchanged after restore';exact(full(),base);
  stage='one disposable local commit with simulated lost acknowledgement';failedNative("SET application_name='solapath_fixture_commit_uncertain';"+begin+verifyLocks+guard+body+post+"COMMIT; SELECT pg_terminate_backend(pg_backend_pid());",/terminating connection due to administrator command/i);
  requirePass(sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='solapath_fixture_commit_uncertain';")==='0');
  const installed=full();structure(installed.cat,true);checkPermissions();exact(installed.data,base.data);mark('NATIVE_COMMIT_OBSERVED_BY_INDEPENDENT_READBACK_AFTER_SIMULATED_LOST_ACK_45_RELATIONS_38_ROUTINES_168_GRANTS');
  stage='reinstall refused';expectSqlFailure(begin+guard+body+'COMMIT;','exact_local_catalog_required');exact(full(),installed);mark('REAPPLICATION_REFUSED_NO_MUTATION');
  stage='local alternate reviewer appointment';
  sql(`INSERT INTO private.safety_backups(profile_id,active_until,enabled) VALUES ('${d.id}',now()+interval '1 hour',true);`);
  stage='restart isolated Auth after baseline dump';compose(['up','-d','--pull','never','--no-build','--wait','--wait-timeout','180','auth']);checkIsolation(['db','auth']);
  stage='fresh signed login after installation';const ta=login(a).token,tb=login(b).token,tc1=login(c).token,td1=login(d).token;
  for(const [p,t] of [[a,ta],[b,tb],[c,tc1],[d,td1]])claim(t,p,'aal1');
  stage='start private PostgREST';compose(['up','-d','--pull','never','--no-build','--wait','--wait-timeout','180','rest']);checkIsolation(['db','auth','rest']);
  for(let n=0;n<30;n++){try{if(call(REST,'/',{token:ta}).status===200)break;}catch{}if(n===29)throw new Error('REST not ready');await sleep(2000);}
  mark('POSTGREST_ADMISSION_INTERNAL_NETWORK');
  stage='real signed AAL1 review denial';const page={p_after_at:null,p_after_id:null};
  expectedFail(rpc('owner_community_page',page,tc1),/mfa_required/);expectedFail(rpc('owner_portal_access',{},tc1),/mfa_required/);expectedFail(rpc('owner_community_page',page,td1),/mfa_required/);
  stage='actual GoTrue TOTP MFA challenge and verification';const tc=await mfa(c,tc1),td=await mfa(d,td1);requirePass(ok(rpc('owner_portal_access',{},tc)).authorized===true);requirePass(ok(rpc('is_safety_reviewer',{},td))===true);
  mark('REAL_GOTRUE_TOTP_AAL2_DISTINCT_OWNER_ALTERNATE_AAL1_DENIED');
  stage='signed filtering and visibility';
  const shared=(t,p,id,title,visibility='circle')=>mutation('/shared_prayers','POST',{id,title,profile_id:p.id,visibility,...(visibility==='circle'?{circle_id:circle}:{})},t);
  const postId=randomUUID(),privateId=randomUUID();
  requirePass(shared(ta,a,postId,'Please pray for my neighbor').status===201);
  requirePass(lookup(tb,'shared_prayers',postId).length===1&&lookup(td,'shared_prayers',postId).length===0);
  denied(shared(ta,a,randomUUID(),'I will hurt you.'),'community_content_not_posted');
  requirePass(shared(ta,a,privateId,'I will hurt you.','private').status===201&&lookup(ta,'shared_prayers',privateId).length===1&&lookup(tb,'shared_prayers',privateId).length===0);
  denied(mutation('/shared_prayers?id=eq.'+privateId,'PATCH',{circle_id:circle,visibility:'circle'},ta),'community_content_not_posted');
  const rb={p_request_id:randomUUID(),p_kind:'shared_prayers',p_item:postId,p_description:'Synthetic moderation report',p_independent:false,p_urgent:false};
  inaccessible(rpc('report_shared_item',rb,undefined));
  const bad=ta.split('.');bad[2]=(bad[2][0]==='A'?'B':'A')+bad[2].slice(1);inaccessible(rpc('report_shared_item',rb,bad.join('.')));
  mark('SIGNED_FILTER_PRIVATE_NOTE_MEMBERSHIP_ANON_TAMPERED_TOKEN_DENIAL');
  stage='signed report deduplication and block/unblock';
  const receipt=ok(rpc('report_shared_item',rb,tb));requirePass(typeof receipt==='string'&&receipt===ok(rpc('report_shared_item',rb,tb)));
  denied(rpc('report_shared_item',{...rb,p_description:'Conflicting description'},tb),'report_request_conflict');
  inaccessible(call(REST,'/community_abuse_reports?select=id',{token:tb}));expectedFail(rpc('owner_community_page',page,tb),/required|denied/);
  requirePass(ok(rpc('block_reported_writer',{p_id:receipt,p_block:true},tb))===true&&lookup(tb,'shared_prayers',postId).length===0);
  requirePass(ok(rpc('block_reported_writer',{p_id:receipt,p_block:false},tb))===false&&lookup(tb,'shared_prayers',postId).length===1);
  requirePass(lookup(tb,'shared_reflections',legacy).length===1);
  const legacyReceipt=ok(rpc('report_shared_item',{p_request_id:randomUUID(),p_kind:'shared_reflections',p_item:legacy,p_description:'Historical fixture report',p_independent:true,p_urgent:true},tb));
  denied(rpc('block_reported_writer',{p_id:legacyReceipt,p_block:true},tb),'member_unavailable');
  mark('SIGNED_REPORT_RECEIPT_DEDUP_CONFLICT_QUEUE_PRIVACY_BLOCK_UNBLOCK');
  stage='independent reviewer escalation and removal';
  const cp=ok(rpc('owner_community_page',page,tc));const lc=cp.items.find(i=>i.id===legacyReceipt),known=cp.items.find(i=>i.id===receipt);
  requirePass(lc?.conflict===true&&lc.description===null&&!lc.actionable&&!lc.can_restrict&&known?.can_restrict);
  const review=(t,id,action)=>rpc('owner_review_community_report',{p_id:id,p_action:action},t);
  denied(review(tc,legacyReceipt,'review'),'independent_review_required');
  const dp=ok(rpc('owner_community_page',page,td));const ld=dp.items.find(i=>i.id===legacyReceipt);requirePass(ld?.actionable&&!ld.conflict&&!ld.can_restrict);
  requirePass(ok(review(td,legacyReceipt,'review'))==='reviewed');
  denied(review(td,legacyReceipt,'removed_restricted'),'independent_review_required');
  requirePass(ok(review(td,legacyReceipt,'removed'))==='resolved');
  requirePass(ok(review(tc,receipt,'review'))==='reviewed'&&ok(review(tc,receipt,'removed_restricted'))==='resolved');
  requirePass(lookup(tb,'shared_prayers',postId).length===0&&lookup(tb,'shared_reflections',legacy).length===0);
  expectedFail(shared(ta,a,randomUUID(),'Benign but restricted'),/restricted|community_content_not_posted/);
  requirePass(shared(ta,a,randomUUID(),'Private note','private').status===201);
  requirePass(sql("SELECT count(*) FROM public.shared_reflections WHERE id='"+legacy+"';")==='1'&&sql('SELECT count(*) FROM private.safety_events;')==='4');
  requirePass(ok(rpc('owner_community_page',page,tc)).items.length===0);
  mark('INDEPENDENT_REVIEWER_CONFLICT_PRIVACY_NO_FALSE_ATTRIBUTION_REMOVAL_RESTRICTION_FOUR_AUDITS');
  stage='quiesce isolated services before latest snapshot';compose(['stop','rest','auth']);
  const afterLogical=logicalFingerprint('postgres',true);
  requirePass(afterLogical.data['public.community_abuse_reports'][0]===2&&afterLogical.data['private.safety_events'][0]===4&&afterLogical.data['private.community_service_restrictions'][0]===1);
  stage='older restore cannot preserve recent reports';requirePass(logicalSql('solapath_recovery_baseline',"SELECT to_regclass('public.community_abuse_reports') IS NULL AND NOT EXISTS(SELECT 1 FROM public.shared_prayers WHERE id='"+postId+"');")==='t');
  mark('STALE_NATIVE_BASELINE_RESTORE_MISSING_NEW_MODERATION_AND_CONTENT');
  stage='native latest dump and isolated logical restore';snapshot('latest');restoreSnapshot('latest','solapath_recovery_latest');
  stage='native latest restored catalog/data fingerprint';
  const restored=logicalFingerprint('solapath_recovery_latest',true);compareLogical(afterLogical,restored);
  stage='native latest restored structural scope and effective permissions';structure(restored.catalog,true);checkPermissions('solapath_recovery_latest');
  requirePass(restored.data['public.community_abuse_reports'][0]===2&&restored.data['private.safety_events'][0]===4&&restored.data['private.community_service_restrictions'][0]===1);
  mark('NATIVE_LATEST_LOGICAL_RESTORE_PRESERVES_ALL_SCOPED_DATA_ACL_REPORTS_AUDITS_RESTRICTION');
  stage='restored synthetic low assurance and restricted-write safeguards';
  const claims=id=>JSON.stringify({sub:id,role:'authenticated',aal:'aal1'});
  const deniedOnRestore=(query,marker,id)=>{const r=spawnSync('docker',trialArgs('solapath_recovery_latest'),{cwd:root,env,input:"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','"+claims(id)+"',true); "+query+"; ROLLBACK;",encoding:'utf8',timeout:15000,maxBuffer:1024*1024});requirePass(r.status!==null&&r.status!==0&&!r.error&&marker.test(r.stderr??''));};
  deniedOnRestore("SELECT public.owner_portal_access()",/mfa_required/,c.id);
  deniedOnRestore("SELECT * FROM public.community_abuse_reports",/permission denied/,b.id);
  deniedOnRestore("INSERT INTO public.shared_prayers(title,profile_id,circle_id,visibility) VALUES('Restricted fixture','"+a.id+"','"+circle+"','circle')",/restricted|community_content_not_posted/,a.id);
  const visible=logicalSql('solapath_recovery_latest',"BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims','"+claims(b.id)+"',true); SELECT count(*) FROM public.shared_prayers WHERE id='"+postId+"'; ROLLBACK;").split(/\r?\n/).at(-1);
  requirePass(visible==='0');compareLogical(afterLogical,logicalFingerprint('solapath_recovery_latest',true));compareLogical(afterLogical,logicalFingerprint('postgres',true));
  mark('NATIVE_RESTORED_RLS_LOW_AAL_RESTRICTION_AND_SOURCE_DATA_PRESERVED');
  stage='retire native logical backup files';compose(['exec','-T','db','rm','-rf',localDumpDir]);
  requirePass(compose(['exec','-T','db','sh','-c','test ! -e /tmp/solapath-native-recovery && echo CLEAN'])==='CLEAN');
  mark('SYNTHETIC_LOGICAL_DUMP_FILES_RETIRED');
  passed=true;
}catch(e){console.log('FAIL_STAGE '+stage);console.log('FAIL_CLASS '+(e?.name??'Error'));const loc=String(e?.stack??'').match(/verify\.mjs:(\d+):(\d+)/);if(loc)console.log('FAIL_SOURCE_LINE '+loc[1]);}
finally{
  try{if(own)compose(['down','--volumes','--remove-orphans','--timeout','10']);if(dockerConfig)requirePass(labels());cleaned=true;mark('SCOPED_CONTAINERS_NETWORK_VOLUMES_REMOVED');}catch{console.log('CLEANUP_NOT_VERIFIED');}
  try{if(envCreated)unlinkSync(envPath);if(dockerConfig)rmSync(dockerConfig,{recursive:true,force:true});requirePass(!existsSync(envPath));mark('SYNTHETIC_CREDENTIAL_FILE_RETIRED');}catch{cleaned=false;}
}
if(passed&&cleaned)console.log('SOLAPATH_NATIVE_RECOVERY_CONCURRENT_LOCKING_AND_SIGNED_SYNTHETIC_MODERATION_FULL_PASS; CLEANUP_PASS');
else {console.log('SOLAPATH_NATIVE_RECOVERY_CONCURRENT_LOCKING_NOT_PASSED');process.exitCode=1;}
