// Synthetic SDK/device fixture; no hosted credentials, sessions or connections.
import assert from 'node:assert/strict';
import {createDeviceFixture as communityFixture,communityEnvelope,CONFIG} from '../community/device-offline.mjs';
import {billingEnvelope} from '../billing/device-offline.mjs';
import {pushEnvelope} from '../push/device-offline.mjs';
import {collectorFor} from './collector.mjs';
export {CONFIG};
export const CATEGORY='former_household_invitation_history';
export const RPC='/rest/v1/rpc/export_my_former_household_invitations_v1';
export function formerHouseholdEnvelope(actor=CONFIG.actorIds.A,n=1005){
 const label=Object.keys(CONFIG.actorIds).find(k=>CONFIG.actorIds[k]===actor);assert.ok(label);
 const day={A:'03',B:'04',C:'05'}[label],issued=`2026-01-${day}T00:00:00+00:00`,accepted=`2026-01-${day}T00:01:00+00:00`;
 const rows=Array.from({length:n},(_,i)=>{
  const role=['issuer','acceptor','both'][i%3];
  return {participant_role:role,issued_at:role==='acceptor'?null:issued,accepted_at:role==='issuer'?null:accepted};
 });
 return {schema_version:1,profile_id:actor,scope_memberships:communityEnvelope(actor,1).scope_memberships,
  table_counts:{[CATEGORY]:n},[CATEGORY]:rows};
}
export function createDeviceFixture({formerHouseholdPayload=formerHouseholdEnvelope(),...options}={}){
 const f=communityFixture({...options,formerHouseholdPayload});
 // Model the explicit four-column membership select, rather than the generic
 // fixture's raw table canaries. The hosted PostgREST response uses this shape.
 f.state.rows.family_account_memberships=f.state.rows.family_account_memberships.map(({id,profile_id,family_profile_id,role})=>({id,profile_id,family_profile_id,role}));
 return {...f,formerHouseholdPayload,collect:collectorFor(f.client),rawFormerHousehold:options=>f.raw(RPC,options)};
}
export async function buildNativePayload(){
 const f=createDeviceFixture();try{
  await f.login();const value=await f.collect(CONFIG.actorIds.A);
  assert.equal(value.export_manifest.schema_version,7);assert.equal(Object.keys(value.export_manifest.table_counts).length,69);
  for(const [payload,names] of [[f.formerHouseholdPayload,[CATEGORY]],[f.communityPayload,Object.keys(f.communityPayload.table_counts)],
   [f.billingPayload,Object.keys(f.billingPayload.table_counts)],[f.payload,['push_devices','push_deliveries']]])
   for(const name of names)assert.deepEqual(value[name],payload[name]);
  for(const name of [CATEGORY,'community_circles','billing_daily_usage','push_devices','push_deliveries'])assert.equal(value[name].length,1005);
  assert.ok(!/PRIVATE_|PRIVATE_SENTINEL|scope_memberships|invite_code/.test(JSON.stringify(value)));
  assert.equal(f.calls.filter(c=>c.path===RPC).length,1);
  value.exported_at='2026-12-13T10:30:00.000Z';return value;
 }finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
}
export const fixtureFor=label=>createDeviceFixture({payload:pushEnvelope(CONFIG.actorIds[label],1),
 billingPayload:billingEnvelope(CONFIG.actorIds[label],1),communityPayload:communityEnvelope(CONFIG.actorIds[label],1),
 formerHouseholdPayload:formerHouseholdEnvelope(CONFIG.actorIds[label],3)});
