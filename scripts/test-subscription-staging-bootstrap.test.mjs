import test from 'node:test';
import assert from 'node:assert/strict';
import {assertContainedNetwork,assertNoDefaultRoutes} from './test-subscription-staging-bootstrap.mjs';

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
