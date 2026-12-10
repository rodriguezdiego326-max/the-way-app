#!/usr/bin/env node
/** Contained local qualification support. No hosted URLs or credentials are accepted.
 * Docker --internal semantics: https://docs.docker.com/reference/cli/docker/network/create/#network-internal-mode---internal
 * Supabase CLI flag: https://supabase.com/docs/reference/cli/global-flags
 * Pinned implementation: https://github.com/supabase/cli/blob/v2.84.2/internal/utils/docker.go
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stripVTControlCharacters} from 'node:util';

const repo = fileURLToPath(new URL('..', import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');
const run = (command, args) => execFileSync(command, args, {encoding:'utf8', stdio:['ignore','pipe','pipe'], timeout:30_000, maxBuffer:4*1024*1024}).trim();
const jsonRun = (command, args) => JSON.parse(run(command, args));
const writeJson = (path, value) => {
  mkdirSync(dirname(path), {recursive:true});
  writeFileSync(path, JSON.stringify(value, null, 2)+'\n');
};
const identifier = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);
const offFlags=['SOLAPATH_BILLING_RELEASE_APPROVED','SOLAPATH_PRODUCTION_BILLING_ENABLED','SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED','SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED'];
const recordedOffFlags=()=>Object.fromEntries(offFlags.map(name=>{assert.equal(process.env[name],'false','qualification_release_controls_must_be_explicitly_false');return [name,false];}));

// Failure-only diagnostics. Never copy raw startup logs, environment, or inspect
// output into CI evidence. Drop sensitive lines before selecting useful errors.
export function formatStartupFailure(log) {
  const categories=[
    ['docker',/error response from daemon|failed to (?:create|start|remove|pull).*?(?:container|image|network)|pull access denied|manifest unknown|no matching manifest|port is already allocated|address already in use/i],
    ['network',/no such host|network is unreachable|network .*?not found|connection refused|connection reset|connection timed out|i\/o timeout|context deadline exceeded|TLS handshake|x509:|dial tcp|lookup .*?(?:failed|timeout)/i],
    ['health',/unhealthy|health[ -]?check.*?(?:fail|error|timeout)|failed to (?:connect|initialize|initialise).*?(?:database|service)/i],
    ['configuration',/invalid (?:config|configuration)|failed to (?:parse|load|read).*?config|unknown (?:flag|option)|unsupported.*?(?:version|option|config)|permission denied/i],
    ['startup',/^(?:error|fatal|panic):|failed to start|failed to migrate|failed to initialize/i],
  ];
  const result=[];
  for(const raw of String(log).split(/\r?\n/)) {
    const line=stripVTControlCharacters(raw).normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim();
    if(/credential|token|secret|password|private[\s_-]*key|authorization|bearer|api[\s_-]*key|service[\s_-]*role/i.test(line))continue;
    if(/^[\[{]|["']?(?:Env|Config|NetworkSettings|Mounts)["']?\s*:|^(?:export|declare)\b|^[A-Z_][A-Z0-9_]*=/i.test(line))continue;
    const category=categories.find(([,pattern])=>pattern.test(line))?.[0];
    if(!category)continue;
    let safe=line.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"']+/gi,uri=>{
      try {
        const parsed=new URL(uri);
        return `${parsed.protocol}//${parsed.username||parsed.password?'[redacted-userinfo]@':''}${parsed.host}${parsed.pathname}${parsed.search?'?[redacted-query]':''}${parsed.hash?'#[redacted-fragment]':''}`;
      }catch{return '[redacted-uri]';}
    });
    safe=safe.replace(/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g,'[redacted-jwt]')
      .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+\b/g,'[redacted-key]')
      .replace(/[A-Za-z0-9_+\/=-]{24,}/g,'[redacted-value]');
    const selected=`[${category}] ${safe}`.slice(0,300);
    if(!result.includes(selected))result.push(selected);
    if(result.length===12)break;
  }
  return result;
}

function startupFailure(path) {
  const info=lstatSync(path);
  assert(info.isFile() && !info.isSymbolicLink() && info.size<=8*1024*1024,'startup_diagnostics_log_unavailable_or_too_large');
  const selected=formatStartupFailure(readFileSync(path,'utf8'));
  process.stdout.write('Startup failure diagnostics (filtered; no raw log retained):\n');
  for(const line of selected)process.stdout.write(line+'\n');
  if(!selected.length)process.stdout.write('No permitted startup error category found; raw log withheld.\n');
}

// Reading kernel route tables sends no DNS, HTTP, or other network packet.
export function assertNoDefaultRoutes(ipv4, ipv6) {
  const lines4=ipv4.trim().split('\n');
  assert(/^Iface\s+Destination\s+Gateway\s+Flags\b/.test(lines4[0]),'invalid_ipv4_route_header');
  const rows4 = lines4.slice(1).filter(Boolean).map(row => row.trim().split(/\s+/));
  assert(rows4.length>0,'ipv4_connected_route_missing');
  for (const row of rows4) {
    assert(row.length>=8, 'invalid_ipv4_route_record');
    assert([row[1],row[2],row[7]].every(value=>/^[0-9a-f]{8}$/i.test(value)) && /^[0-9a-f]+$/i.test(row[3]),'invalid_ipv4_route_fields');
    assert(!(row[1]==='00000000' && row[7]==='00000000' && (parseInt(row[3],16)&1)), 'ipv4_default_route_present');
    assert(row[2]==='00000000', 'ipv4_gateway_route_present');
  }
  const rows6 = ipv6.trim().split('\n').filter(Boolean).map(row => row.trim().split(/\s+/));
  for (const row of rows6) {
    assert(row.length===10, 'invalid_ipv6_route_record');
    assert([row[0],row[2],row[4]].every(value=>/^[0-9a-f]{32}$/i.test(value)) && /^[0-9a-f]+$/i.test(row[8]),'invalid_ipv6_route_fields');
    const flags=parseInt(row[8],16);
    // Linux may list an unreachable/reject default on lo. It provides no route.
    const usable=(flags&1)!==0 && (flags&0x200)===0;
    assert(!(row[0]==='0'.repeat(32) && row[1]==='00' && usable), 'ipv6_default_route_present');
    assert(!usable || row[4]==='0'.repeat(32), 'ipv6_gateway_route_present');
  }
  return {ipv4_rows:rows4.length, ipv6_rows:rows6.length, default_route_present:false, route_tables_sha256:sha256(ipv4+'\n'+ipv6)};
}

export function assertContainedNetwork({network, containers, routes, networkName, project, empty=false}) {
  assert(identifier(networkName) && identifier(project), 'invalid_local_identity');
  assert(network?.Name===networkName && typeof network.Id==='string', 'network_identity_mismatch');
  assert(network.Driver==='bridge' && network.Internal===true, 'external_network_forbidden');
  assert(network.EnableIPv6===false, 'unexpected_ipv6_network');
  assert(network.Options?.['com.docker.network.bridge.host_binding_ipv4']==='127.0.0.1', 'nonlocal_port_binding_default');
  assert(network.Labels?.['solapath.qualification']==='subscription-staging-bootstrap', 'unowned_network');
  const endpoints=Object.keys(network.Containers??{}).sort();
  assert.deepEqual(endpoints, containers.map(c=>c.Id).sort(), 'unaccounted_network_container');
  if(empty) assert.equal(containers.length, 0, 'network_not_empty_before_start');
  else assert(containers.some(c=>c.Name===`/supabase_db_${project}`), 'database_container_missing');
  const evidence=[];
  for(const c of containers) {
    assert(c.Config?.Labels?.['com.supabase.cli.project']===project, 'foreign_project_container');
    assert(c.State?.Running===true && Number.isSafeInteger(c.State.Pid) && c.State.Pid>0, 'container_not_running');
    assert.deepEqual(Object.keys(c.NetworkSettings?.Networks??{}), [networkName], 'additional_network_forbidden');
    assert(c.NetworkSettings.Networks[networkName].NetworkID===network.Id, 'attached_network_identity_mismatch');
    assert([networkName,network.Id].includes(c.HostConfig?.NetworkMode), 'unsafe_network_mode');
    assert(c.HostConfig.Privileged!==true && c.HostConfig.PidMode!=='host', 'privileged_container_forbidden');
    assert(!(c.HostConfig.CapAdd??[]).some(cap=>['NET_ADMIN','SYS_ADMIN','SYS_MODULE'].includes(cap.replace(/^CAP_/,''))), 'unsafe_container_capability');
    assert(!(c.Mounts??[]).some(m=>/(?:docker|podman)\.sock$/.test(m.Source??'') || /(?:docker|podman)\.sock$/.test(m.Destination??'') || (m.Type==='bind' && ['/', '/proc', '/sys', '/run', '/var/run'].includes(m.Source))), 'host_escape_mount_forbidden');
    // Do not print container environment values, even on a failed assertion.
    assert(!(c.Config.Env??[]).some(value=>/^(?:https?|all)_proxy=.+/i.test(value)), 'container_proxy_forbidden');
    const route=routes[c.Id];
    assert(route && typeof route.ipv4==='string' && typeof route.ipv6==='string', 'route_evidence_missing');
    const checked=assertNoDefaultRoutes(route.ipv4,route.ipv6);
    evidence.push({name:c.Name.slice(1),image_id:c.Image,exclusive_internal_network:true,...checked});
  }
  return {network:networkName,driver:'bridge',internal:true,ipv6_enabled:false,default_host_binding:'127.0.0.1',containers:evidence,no_send_assertion:true,external_probe_sent:false};
}

function checkNetwork(networkName, project, phase, output) {
  assert(['before-start','before-sql','before-reset','after-reset','after-tests'].includes(phase),'invalid_network_phase');
  const flags=recordedOffFlags();
  const [network]=jsonRun('docker',['network','inspect',networkName]);
  const ids=run('docker',['ps','--all','--quiet','--filter',`label=com.supabase.cli.project=${project}`]).split('\n').filter(Boolean);
  const containers=ids.length?jsonRun('docker',['inspect',...ids]):[];
  const routes={};
  for(const c of containers) {
    assert(Number.isSafeInteger(c.State?.Pid) && c.State.Pid>0,'invalid_container_pid');
    const prefix=`/proc/${c.State.Pid}/net/`;
    routes[c.Id]={ipv4:run('sudo',['-n','cat',prefix+'route']),ipv6:run('sudo',['-n','cat',prefix+'ipv6_route'])};
  }
  const checked=assertContainedNetwork({network,containers,routes,networkName,project,empty:phase==='before-start'});
  writeJson(resolve(output),{format:1,status:'passed',phase,checked_at_utc:new Date().toISOString(),source_commit:run('git',['-C',repo,'rev-parse','HEAD']),release_controls:flags,...checked});
  process.stdout.write(`Containment ${phase}: PASS; ${containers.length} containers; no external packet sent.\n`);
}

function recordStep(root, name) {
  assert(['candidate-rollback','rls-default-off','ledger-recovery','cleanup'].includes(name),'unknown_validation_step');
  writeJson(join(resolve(root),'validation',name+'.json'),{format:1,status:'passed',step:name,scope:'contained_local_synthetic_database_only',hosted_execution:false,real_auth_session_evidence:false,recorded_at_utc:new Date().toISOString()});
}

function finalize(root) {
  root=resolve(root);
  for(const name of ['before-start','before-sql','before-reset','after-reset','after-tests']) {
    assert.equal(JSON.parse(readFileSync(join(root,'validation','network-'+name+'.json'),'utf8')).status,'passed');
  }
  for(const name of ['candidate-rollback','rls-default-off','ledger-recovery','cleanup']) {
    assert.equal(JSON.parse(readFileSync(join(root,'validation',name+'.json'),'utf8')).status,'passed');
  }
  const files=[];
  function visit(path) {
    for(const entry of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      const target=join(path,entry.name);
      assert(!lstatSync(target).isSymbolicLink(),'artifact_symlink_forbidden');
      if(entry.isDirectory())visit(target);
      else if(entry.name!=='qualification-evidence.json') {
        const bytes=readFileSync(target);
        files.push({path:relative(root,target),bytes:bytes.length,sha256:sha256(bytes)});
      }
    }
  }
  visit(root);
  assert(files.some(f=>f.path==='bootstrap/prerequisite.sql') && files.some(f=>f.path==='bootstrap/manifest.json'),'bootstrap_artifacts_missing');
  assert(files.some(f=>f.path==='candidate/candidate.sql') && files.some(f=>f.path==='candidate/manifest.json'),'candidate_artifacts_missing');
  assert.equal(files.filter(f=>/^migrations\/\d+_subscription_staging_qualification\.sql$/.test(f.path)).length,1,'generated_migration_missing');
  writeJson(join(root,'qualification-evidence.json'),{
    format:1,status:'passed_contained_local_qualification',source_commit:run('git',['-C',repo,'rev-parse','HEAD']),source_tree:run('git',['-C',repo,'rev-parse','HEAD^{tree}']),
    checked_at_utc:new Date().toISOString(),github_run_id:process.env.GITHUB_RUN_ID??null,github_run_attempt:process.env.GITHUB_RUN_ATTEMPT??null,
    tools:{node:process.version,supabase:run('supabase',['--version']),docker_server:run('docker',['version','--format','{{.Server.Version}}']),psql:run('psql',['--version'])},
    release_controls:recordedOffFlags(),
    boundaries:{hosted_execution:false,production_flags_enabled:false,real_auth_session_evidence:false,apple_requests:false,full_repository_migration_replay:false,direct_library_included:false,local_emergency_switch_test:'synthetic_transaction_rolled_back'},
    local_application:'direct_psql_transactions_no_migration_ledger_claim',hosted_migration_ledger_id:null,artifacts:files
  });
  process.stdout.write(`Qualification evidence: ${files.length} artifact hashes recorded; hosted execution remains unproven.\n`);
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [command,...args]=process.argv.slice(2);
    if(command==='network' && args.length===4)checkNetwork(...args);
    else if(command==='startup-failure' && args.length===1)startupFailure(...args);
    else if(command==='record-step' && args.length===2)recordStep(...args);
    else if(command==='finalize' && args.length===1)finalize(...args);
    else throw Error('usage: network <name> <project> <phase> <evidence.json> | startup-failure <private-log> | record-step <artifact-root> <name> | finalize <artifact-root>');
  } catch(error) {
    process.stderr.write(`Qualification stopped: ${error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.message}\n`);
    process.exitCode=1;
  }
}
