import test from 'node:test';
import assert from 'node:assert/strict';
import {assertContainedNetwork,assertNoDefaultRoutes,formatStartupFailure,assertProviderMigrationBody} from './test-subscription-staging-bootstrap.mjs';
import {assertDbRelayTarget} from './subscription-staging-db-relay.mjs';

const project='solapath-subscription-db',networkName='solapath-staging-internal';
const ipv4='Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\neth0\t000013AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n';
const ipv6='00000000000000000000000000000000 00 00000000000000000000000000000000 00 00000000000000000000000000000000 ffffffff 00000001 00000000 00200200 lo\n';
function fixture() {
  const network={Name:networkName,Id:'internal-id',Driver:'bridge',Internal:true,EnableIPv6:false,Options:{'com.docker.network.bridge.host_binding_ipv4':'127.0.0.1'},Labels:{'solapath.qualification':'subscription-staging-bootstrap'},Containers:{'db-id':{}}};
  const container={Id:'db-id',Name:`/supabase_db_${project}`,Image:'sha256:test-image',State:{Running:true,Pid:123},Config:{Labels:{'com.supabase.cli.project':project},Env:['LOCAL_ONLY=true']},HostConfig:{NetworkMode:networkName,Privileged:false,CapAdd:[]},Mounts:[],NetworkSettings:{Networks:{[networkName]:{NetworkID:'internal-id'}}}};
  return {network,containers:[container],routes:{'db-id':{ipv4,ipv6}},networkName,project};
}
test('accepts an exclusive internal bridge with no usable external route',()=>{
  const result=assertContainedNetwork(fixture());
  assert.equal(result.external_probe_sent,false);
  assert.equal(result.containers[0].default_route_present,false);
});
test('requires an empty owned internal bridge before startup',()=>{
  const value=fixture();value.empty=true;
  assert.throws(()=>assertContainedNetwork(value),/network_not_empty/);
  value.containers=[];value.network.Containers={};value.routes={};
  assert.equal(assertContainedNetwork(value).containers.length,0);
});
for(const [name,mutate,pattern] of [
  ['external bridge',v=>v.network.Internal=false,/external_network/],
  ['unowned bridge',v=>v.network.Labels={},/unowned_network/],
  ['nonlocal port binding',v=>v.network.Options['com.docker.network.bridge.host_binding_ipv4']='0.0.0.0',/nonlocal_port/],
  ['additional network',v=>v.containers[0].NetworkSettings.Networks.bridge={NetworkID:'outside'},/additional_network/],
  ['unaccounted container',v=>v.network.Containers.other={},/unaccounted_network/],
  ['privileged container',v=>v.containers[0].HostConfig.Privileged=true,/privileged_container/],
  ['routing capability',v=>v.containers[0].HostConfig.CapAdd=['NET_ADMIN'],/unsafe_container_capability/],
  ['host Docker socket',v=>v.containers[0].Mounts=[{Source:'/var/run/docker.sock',Destination:'/run/docker.sock',Type:'bind'}],/host_escape_mount/],
  ['HTTP proxy',v=>v.containers[0].Config.Env.push('HTTPS_PROXY=http://host:3128'),/container_proxy/],
  ['missing route observation',v=>v.routes={},/route_evidence_missing/],
])test(`rejects ${name} before SQL`,()=>{const value=fixture();mutate(value);assert.throws(()=>assertContainedNetwork(value),pattern);});
test('rejects IPv4 default routes without sending traffic',()=>{
  assert.throws(()=>assertNoDefaultRoutes(ipv4+'eth0\t00000000\t010013AC\t0003\t0\t0\t0\t00000000\t0\t0\t0\n',ipv6),/ipv4_default_route/);
});
test('rejects empty or malformed route observations',()=>{
  assert.throws(()=>assertNoDefaultRoutes('',ipv6),/invalid_ipv4_route_header/);
  assert.throws(()=>assertNoDefaultRoutes(ipv4.replace('0001','broken'),ipv6),/invalid_ipv4_route_fields/);
});
test('rejects a nondefault gateway route too',()=>{
  assert.throws(()=>assertNoDefaultRoutes(ipv4+'eth0\t01010101\t010013AC\t0007\t0\t0\t0\tFFFFFFFF\t0\t0\t0\n',ipv6),/ipv4_gateway_route/);
});
test('rejects usable IPv6 default routes while allowing kernel reject entries',()=>{
  const external='00000000000000000000000000000000 00 00000000000000000000000000000000 00 fe800000000000000000000000000001 00000400 00000001 00000000 00000003 eth0\n';
  assert.throws(()=>assertNoDefaultRoutes(ipv4,external),/ipv6_default_route/);
});

test('startup diagnostics preserve common Docker, network, health and config causes',()=>{
  const result=formatStartupFailure([
    'Error response from daemon: network local-test not found',
    'failed to connect: dial tcp 127.0.0.1:55322: connection refused',
    'lookup ghcr.io: no such host',
    'container db is unhealthy; health check failed',
    'invalid configuration: unsupported version 17',
  ].join('\n'));
  assert.equal(result.length,5);
  assert.match(result.join('\n'),/network local-test not found/);
  assert.match(result.join('\n'),/connection refused/);
  assert.match(result.join('\n'),/no such host/);
  assert.match(result.join('\n'),/unhealthy/);
  assert.match(result.join('\n'),/unsupported version 17/);
});
test('startup diagnostics drop whole lines mentioning credential material or raw environment',()=>{
  const labels=['credentials','token','secret','password','private_key','Authorization','Bearer','API_KEY','SERVICE_ROLE_KEY'];
  const lines=labels.map((name,i)=>`Error: ${name}=short-sensitive-${i}`);
  lines.push('ENV_SAMPLE=error: short-sensitive-env','{"State":{"Error":"failed to start"},"Env":["LOCAL=short-sensitive-json"]}');
  assert.deepEqual(formatStartupFailure(lines.join('\n')),[]);
});
test('startup diagnostics scrub URI userinfo, queries, fragments, JWTs and modern keys',()=>{
  const jwt='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJsb2NhbCJ9.abcdef0123456789signature';
  const key='sb_publishable_shortvalue';
  const opaque='OpaqueValue0123456789abcdefghijk';
  const result=formatStartupFailure([
    'Error: connection refused at postgresql://tiny:shortpass@127.0.0.1:55322/postgres?mode=hidden-query#hidden-fragment',
    `Error: failed to start ${jwt}`,
    `Error: failed to start ${key}`,
    `Error: failed to start ${opaque}`,
  ].join('\n')).join('\n');
  for(const secret of ['tiny','shortpass','hidden-query','hidden-fragment',jwt,key,opaque])assert(!result.includes(secret));
  assert.match(result,/127\.0\.0\.1:55322/);
  assert.match(result,/redacted-userinfo/);
  assert.match(result,/redacted-jwt/);
  assert.match(result,/redacted-key/);
  assert.match(result,/redacted-value/);
});
test('startup diagnostics normalize terminal and invisible controls before secret screening',()=>{
  assert.deepEqual(formatStartupFailure('Error: pass\u001b[31mword=hidden\nError: se\u200bcret=hidden'),[]);
});
test('startup diagnostic output is bounded and unrelated raw log lines stay excluded',()=>{
  const input=Array.from({length:40},(_,i)=>`Error: connection refused ${i} ${'x '.repeat(400)}`).join('\n');
  const result=formatStartupFailure(input);
  assert.equal(result.length,12);
  assert(result.every(line=>line.length<=300));
  assert.deepEqual(formatStartupFailure('Starting containers\nordinary local output\nrandom opaque account data'),[]);
});

function relayFixture() {
  const value=fixture(),container=value.containers[0];
  container.Id='a'.repeat(64);container.Image='sha256:'+'b'.repeat(64);
  container.NetworkSettings.Networks[networkName].IPAddress='172.19.0.2';
  container.NetworkSettings.Ports={'5432/tcp':null};
  value.network.Containers={[container.Id]:{Name:`supabase_db_${project}`,IPv4Address:'172.19.0.2/16'}};
  value.network.IPAM={Config:[{Subnet:'172.19.0.0/16',Gateway:'172.19.0.1'}]};
  return {network:value.network,container,route:{ipv4,ipv6},networkName};
}
test('relay accepts only the fixed named running DB at its actual internal IPv4 endpoint',()=>{
  const value=relayFixture(),checked=assertDbRelayTarget(value);
  assert.equal(checked.ipv4,'172.19.0.2');
  assert.equal(checked.container_id,value.container.Id);
  assert.equal(checked.route_tables_sha256,assertNoDefaultRoutes(ipv4,ipv6).route_tables_sha256);
});
for(const [name,mutate,pattern] of [
  ['different database name',v=>v.container.Name='/another-db',/relay_database_name/],
  ['nonrunning target',v=>v.container.State.Running=false,/container_not_running/],
  ['second target network',v=>v.container.NetworkSettings.Networks.bridge={NetworkID:'outside'},/additional_network/],
  ['non-IP destination',v=>v.container.NetworkSettings.Networks[networkName].IPAddress='example.invalid',/relay_target_not_private/],
  ['external target IP',v=>v.container.NetworkSettings.Networks[networkName].IPAddress='8.8.8.8',/relay_target_not_private/],
  ['mismatched endpoint',v=>v.network.Containers[v.container.Id].IPv4Address='172.19.0.3/16',/relay_endpoint_address/],
  ['target outside subnet',v=>v.network.IPAM.Config[0].Subnet='192.168.1.0/24',/relay_target_outside/],
  ['effective published mapping',v=>v.container.NetworkSettings.Ports['5432/tcp']=[{HostIp:'127.0.0.1',HostPort:'55322'}],/relay_unexpected_published/],
])test(`relay refuses ${name}`,()=>{const value=relayFixture();mutate(value);assert.throws(()=>assertDbRelayTarget(value),pattern);});
test('relay rejects any pinned identity or IP change on a new connection',()=>{
  const value=relayFixture(),pinned=assertDbRelayTarget(value);
  for(const field of ['network_id','container_id','image_id','ipv4'])assert.throws(()=>assertDbRelayTarget({...value,pinned:{...pinned,[field]:'changed'}}),/relay_target_identity_changed/);
});
test('reset rearm rejects the old container and permits only a new identity on the same network and image',()=>{
  const value=relayFixture(),previous=assertDbRelayTarget(value);
  assert.throws(()=>assertDbRelayTarget({...value,previous}),/relay_reset_old_container/);
  value.container.Id='c'.repeat(64);
  value.network.Containers={[value.container.Id]:{Name:`supabase_db_${project}`,IPv4Address:'172.19.0.2/16'}};
  assert.equal(assertDbRelayTarget({...value,previous}).container_id,value.container.Id);
  for(const field of ['network_id','image_id'])assert.throws(()=>assertDbRelayTarget({...value,previous:{...previous,[field]:'changed'}}),/relay_reset_network_or_image_changed/);
});

test('provider migration body rejects transaction control without rejecting PL/pgSQL bodies',()=>{
  const body="DO $$ BEGIN PERFORM 1; END; $$;\nCREATE FUNCTION example() RETURNS void LANGUAGE plpgsql AS $body$ BEGIN RETURN; END; $body$;";
  assert.equal(assertProviderMigrationBody(body),2);
  for(const command of ['BEGIN;','COMMIT;','END;','ROLLBACK;','START TRANSACTION;','SAVEPOINT sample;','RELEASE SAVEPOINT sample;','PREPARE TRANSACTION \'sample\';','SET TRANSACTION READ WRITE;'])assert.throws(()=>assertProviderMigrationBody('-- outer control forbidden\n'+command+'\n'+body),/transaction_command_forbidden/);
});
