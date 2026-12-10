#!/usr/bin/env node
/** Fixed Linux-host path to the contained qualification DB; never a general proxy.
 * Internal Docker networks do not install published-port mappings. The host may
 * reach their container IPs: https://docs.docker.com/reference/cli/docker/network/create/#network-internal-mode---internal
 * CLI 2.84.2 uses 127.0.0.1:55322 and PG17 reset replaces the DB container.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import net from 'node:net';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {assertContainedNetwork} from './test-subscription-staging-bootstrap.mjs';

const script=fileURLToPath(import.meta.url);
const PROJECT='solapath-subscription-db';
const CONTAINER=`supabase_db_${PROJECT}`;
const HOST='127.0.0.1', PORT=55322, TARGET_PORT=5432;
const sha256=value=>createHash('sha256').update(value).digest('hex');
const safeReason=error=>/^(?:relay|container|network|external|unexpected|nonlocal|unowned|unaccounted|database|foreign|additional|attached|unsafe|privileged|host_escape|route|ipv4|ipv6|invalid)_[a-z0-9_]{1,80}$/.test(String(error?.message??'').split('\n')[0])?String(error.message).split('\n')[0]:'relay_lifecycle_or_containment_failed';
const run=(command,args)=>execFileSync(command,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:5_000,maxBuffer:4*1024*1024}).trim();
const jsonRun=(command,args)=>JSON.parse(run(command,args));
const statePath=directory=>join(resolve(directory),'state.json');
const readState=directory=>JSON.parse(readFileSync(statePath(directory),'utf8'));
function writeJson(path,value) {
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  const temporary=path+'.tmp';
  writeFileSync(temporary,JSON.stringify(value,null,2)+'\n',{mode:0o600});
  renameSync(temporary,path);
}
function processIdentity(pid) {
  const stat=readFileSync(`/proc/${pid}/stat`,'utf8');
  return stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];
}
function ownedProcess(state) {
  if(!Number.isSafeInteger(state.pid) || state.pid<=1)return false;
  try {
    const command=readFileSync(`/proc/${state.pid}/cmdline`,'utf8').split('\0');
    return command[1]===script && command[2]==='start' && command[3]===state.network_name && resolve(command[4])===state.directory && processIdentity(state.pid)===state.process_start;
  } catch{return false;}
}
const ipNumber=value=>value.split('.').reduce((number,part)=>((number<<8)+Number(part))>>>0,0);
function insideSubnet(ip,subnet) {
  const [address,bitsText]=String(subnet).split('/'),bits=Number(bitsText);
  if(!net.isIPv4(address)||!/^\d+$/.test(bitsText??'')||bits<1||bits>30)return false;
  const mask=(0xffffffff<<(32-bits))>>>0,network=(ipNumber(address)&mask)>>>0,target=ipNumber(ip);
  return ((target&mask)>>>0)===network && target!==network && target!==((network|(~mask>>>0))>>>0);
}

// Pure guard used at first bind, for EVERY accepted connection, and after reset.
// Other service endpoints are checked by the separate full-network SQL guard.
export function assertDbRelayTarget({network,container,route,networkName,pinned=null,previous=null}) {
  assert(container?.Name===`/${CONTAINER}`,'relay_database_name_mismatch');
  assert(/^[a-f0-9]{64}$/.test(container.Id),'relay_database_id_invalid');
  assert(/^sha256:[a-f0-9]{64}$/.test(container.Image),'relay_database_image_invalid');
  const endpoint=network?.Containers?.[container.Id];
  assert(endpoint,'relay_database_endpoint_missing');
  const checked=assertContainedNetwork({network:{...network,Containers:{[container.Id]:endpoint}},containers:[container],routes:{[container.Id]:route},networkName,project:PROJECT});
  const ip=container.NetworkSettings.Networks[networkName].IPAddress;
  assert(net.isIPv4(ip) && (ip.startsWith('10.') || ip.startsWith('192.168.') || (Number(ip.split('.')[0])===172 && Number(ip.split('.')[1])>=16 && Number(ip.split('.')[1])<=31)),'relay_target_not_private_ipv4');
  assert(endpoint.Name===CONTAINER && String(endpoint.IPv4Address).split('/')[0]===ip,'relay_endpoint_address_mismatch');
  assert((network.IPAM?.Config??[]).some(config=>insideSubnet(ip,config.Subnet) && ip!==config.Gateway),'relay_target_outside_subnet');
  assert((container.NetworkSettings.Ports?.['5432/tcp']??[]).length===0,'relay_unexpected_published_port');
  const identity={network_id:network.Id,container_id:container.Id,image_id:container.Image,ipv4:ip};
  if(previous) {
    assert(identity.network_id===previous.network_id && identity.image_id===previous.image_id,'relay_reset_network_or_image_changed');
    assert(identity.container_id!==previous.container_id,'relay_reset_old_container_forbidden');
  }
  if(pinned)assert(Object.keys(identity).every(key=>identity[key]===pinned[key]),'relay_target_identity_changed');
  return {...identity,route_tables_sha256:checked.containers[0].route_tables_sha256};
}
function inspectNetwork(networkName) {
  const [network]=jsonRun('docker',['network','inspect',networkName]);
  assert(network?.Name===networkName && network.Driver==='bridge' && network.Internal===true && network.EnableIPv6===false,'relay_internal_network_required');
  assert(network.Options?.['com.docker.network.bridge.host_binding_ipv4']===HOST && network.Labels?.['solapath.qualification']==='subscription-staging-bootstrap','relay_owned_loopback_network_required');
  return network;
}
function target(networkName,networkId,{pinned=null,previous=null,waiting=false}={}) {
  let container;
  try {[container]=jsonRun('docker',['inspect','--type','container',CONTAINER]);}
  catch(error) {
    if(waiting && /No such (?:object|container)/i.test(String(error.stderr??'')))return null;
    throw Error('relay_database_inspection_failed');
  }
  if(waiting && (container.State?.Running!==true || (previous && container.Id===previous.container_id)))return null;
  // Read the bridge AFTER Running to avoid a pre-attachment endpoint snapshot.
  const network=inspectNetwork(networkName);
  assert(network.Id===networkId,'relay_network_identity_changed');
  assert(Number.isSafeInteger(container.State?.Pid) && container.State.Pid>0,'relay_database_not_running');
  const prefix=`/proc/${container.State.Pid}/net/`;
  const route={ipv4:run('sudo',['-n','cat',prefix+'route']),ipv6:run('sudo',['-n','cat',prefix+'ipv6_route'])};
  return assertDbRelayTarget({network,container,route,networkName,pinned,previous});
}
function bindServer(server) {
  return new Promise((resolvePromise,reject)=>{
    const failed=()=>reject(Error('relay_loopback_bind_failed'));
    server.once('error',failed);
    server.listen({host:HOST,port:PORT,exclusive:true},()=>{
      server.removeListener('error',failed);
      const address=server.address();
      assert(address && address.address===HOST && address.port===PORT,'relay_listener_identity_mismatch');
      resolvePromise();
    });
  });
}
async function assertListenerGone() {
  const server=net.createServer(socket=>socket.destroy());
  await bindServer(server); // Exclusive bind proves no listener remains; sends no packet.
  await new Promise(resolvePromise=>server.close(resolvePromise));
}
async function start(networkName,directory,previousDirectory) {
  assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(networkName),'relay_invalid_network_name');
  directory=resolve(directory);
  assert(!existsSync(statePath(directory)),'relay_state_already_exists');
  const network=inspectNetwork(networkName);
  const previous=previousDirectory?readState(previousDirectory):null;
  if(previous)assert(previous.status==='stopped' && previous.listener_gone===true && previous.target,'relay_reset_previous_not_stopped');
  const state={format:1,directory,pid:process.pid,process_start:processIdentity(process.pid),network_name:networkName,network_id:network.Id,status:'watching',started_at_utc:new Date().toISOString(),reset_rearm:Boolean(previous),forwarded_connections:0};
  let server,monitor,stopping=false;
  const sockets=new Set();
  const persist=()=>writeJson(statePath(directory),state);
  const halt=(failed=false,reason='relay_lifecycle_or_containment_failed')=>{
    if(stopping)return;
    stopping=true;
    if(monitor)clearInterval(monitor);
    for(const socket of sockets)socket.destroy();
    server?.close();
    state.status=failed?'failed':'stopped';
    if(failed){state.failure_code=reason;process.stderr.write(`Error: fixed DB relay guard stopped (${reason}); raw details withheld.\n`);}
    state.stopped_at_utc=new Date().toISOString();
    persist();
    process.exitCode=failed?1:0;
  };
  process.once('SIGTERM',()=>halt());
  process.once('SIGINT',()=>halt());
  persist();
  try {
    const deadline=Date.now()+300_000;
    while(!stopping && !state.target && Date.now()<deadline) {
      state.target=target(networkName,network.Id,{previous:previous?.target,waiting:true});
      if(!state.target)await delay(100);
    }
    if(stopping)return;
    assert(state.target,'relay_database_discovery_timeout');
    server=net.createServer({pauseOnConnect:true},client=>{
      sockets.add(client);
      client.on('close',()=>sockets.delete(client));
      client.on('error',()=>{});
      if(stopping || sockets.size>16){client.destroy();return;}
      let destination;
      try {destination=target(networkName,network.Id,{pinned:state.target});}
      catch(error) {client.destroy();halt(true,safeReason(error));return;}
      const upstream=net.createConnection({host:destination.ipv4,port:TARGET_PORT});
      sockets.add(upstream);
      upstream.setTimeout(60_000);
      client.setTimeout(60_000);
      const close=()=>{client.destroy();upstream.destroy();};
      client.on('timeout',close);upstream.on('timeout',close);
      client.on('error',close);upstream.on('error',close);
      client.on('close',()=>upstream.destroy());
      upstream.on('close',()=>{sockets.delete(upstream);client.destroy();});
      upstream.once('connect',()=>{
        state.forwarded_connections++;
        persist();
        client.pipe(upstream);upstream.pipe(client);client.resume();
      });
    });
    await bindServer(server);
    server.on('error',()=>halt(true));
    state.status='ready';state.ready_at_utc=new Date().toISOString();persist();
    // Bound active connections cannot continue after an observed identity change.
    monitor=setInterval(()=>{try{target(networkName,network.Id,{pinned:state.target});}catch(error){halt(true,safeReason(error));}},1000);
    process.stdout.write('Fixed loopback DB relay ready; exclusive internal target validated.\n');
  }catch(error){halt(true,safeReason(error));throw Error(safeReason(error));}
}
async function waitArmed(directory) {
  const deadline=Date.now()+10_000;
  while(Date.now()<deadline) {
    if(existsSync(statePath(directory))) {
      const state=readState(directory);
      assert(['watching','ready'].includes(state.status) && ownedProcess(state),'relay_watcher_not_running');
      process.stdout.write('DB relay watcher armed before CLI startup.\n');return;
    }
    await delay(100);
  }
  throw Error('relay_watcher_arm_timeout');
}
function evidence(directory,output) {
  const state=readState(directory);
  assert(state.status==='ready' && ownedProcess(state) && state.forwarded_connections>0,'relay_readiness_unproven');
  const checked=target(state.network_name,state.network_id,{pinned:state.target});
  writeJson(resolve(output),{format:1,status:'passed',checked_at_utc:new Date().toISOString(),scope:'contained_local_database_only',listen_host:HOST,listen_port:PORT,target_port:TARGET_PORT,network:state.network_name,network_id_sha256:sha256(checked.network_id),container:CONTAINER,container_id_sha256:sha256(checked.container_id),image_id:checked.image_id,target_ipv4_sha256:sha256(checked.ipv4),route_tables_sha256:checked.route_tables_sha256,exclusive_internal_network:true,external_probe_sent:false,general_proxy:false,reset_rearm:state.reset_rearm,forwarded_connections:state.forwarded_connections,ready_at_utc:state.ready_at_utc});
  process.stdout.write('DB relay readiness PASS; fixed local path used and target revalidated.\n');
}
async function stop(directory,output) {
  let state=existsSync(statePath(directory))?readState(directory):null;
  if(state && ownedProcess(state)) {
    process.kill(state.pid,'SIGTERM');
    const deadline=Date.now()+10_000;
    while(ownedProcess(state) && Date.now()<deadline)await delay(100);
    if(ownedProcess(state)){process.kill(state.pid,'SIGKILL');await delay(100);}
    assert(!ownedProcess(state),'relay_process_did_not_stop');
  }
  await assertListenerGone();
  if(state){state=readState(directory);state.status='stopped';state.listener_gone=true;state.stopped_at_utc=new Date().toISOString();writeJson(statePath(directory),state);}
  writeJson(resolve(output),{format:1,status:'passed',checked_at_utc:new Date().toISOString(),listen_host:HOST,listen_port:PORT,owned_process_stopped:true,listener_gone:true,no_send_assertion:true});
  process.stdout.write('DB relay stopped; exclusive bind confirms listener removed without a probe.\n');
}
if(process.argv[1] && resolve(process.argv[1])===script) {
  try {
    const [command,...args]=process.argv.slice(2);
    if(command==='start' && (args.length===2 || args.length===3))await start(...args);
    else if(command==='wait-armed' && args.length===1)await waitArmed(...args);
    else if(command==='evidence' && args.length===2)evidence(...args);
    else if(command==='stop' && args.length===2)await stop(...args);
    else throw Error('relay_invalid_command');
  }catch(error){
    // Only bounded code-shaped reasons from our guards are permitted, never raw errors.
    process.stderr.write(`Error: fixed DB relay failed (${safeReason(error)}); raw details withheld.\n`);
    process.exitCode=1;
  }
}
