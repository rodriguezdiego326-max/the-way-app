// Synthetic SDK/device fixture. No hosted credentials or connections.
import assert from 'node:assert/strict';
import {createDeviceFixture as billingFixture,billingEnvelope,CONFIG} from '../billing/device-offline.mjs';
import {pushEnvelope} from '../push/device-offline.mjs';
import {id,FA,FB} from '../../data-export-fixture.mjs';
import {collectorFor} from './collector.mjs';
export {CONFIG};
export const RPC='/rest/v1/rpc/export_my_community_records_v1';
export function communityEnvelope(actor=CONFIG.actorIds.A,n=1005){
 const stamp='2026-01-01T00:00:00+00:00',expired='2026-01-02T00:00:00+00:00';
 const label=Object.keys(CONFIG.actorIds).find(k=>CONFIG.actorIds[k]===actor);assert.ok(label);
 const family=label==='B'?FB:FA,role=label==='C'?'ADULT':'OWNER';
 const rows={
  community_app_roles:label==='C'?[]:[{role:'APP_ADMIN',active:false,created_at:stamp,updated_at:stamp}],
  community_church_profiles:[{name:'Synthetic church '+label,city:null,website:null,created_at:stamp,source:'user_created'}],
  community_circles:Array.from({length:n},(_,i)=>({name:'Synthetic circle '+label+' '+i,circle_type:'Other',description:null,privacy:'PRIVATE',created_at:stamp,updated_at:stamp})),
  community_family_memberships:[{family_reference:family,role,joined_at:stamp}],
  community_family_invitations:[{participant_role:label==='C'?'acceptor':'issuer',expires_at:expired,accepted_at:stamp,revoked_at:expired,created_at:stamp}],
  community_sermons:[{date:stamp,speaker:null,title:'Synthetic sermon '+label,passage:'Psalm 23',series:null,created_at:stamp}],
 };
 return {schema_version:1,profile_id:actor,scope_memberships:[{id:id(300+(label==='A'?0:label==='B'?1:2)),family_profile_id:family,role}],
  table_counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length])),...rows};
}
export function createDeviceFixture({communityPayload=communityEnvelope(),...options}={}){
 const f=billingFixture({...options,communityPayload});
 f.state.rows.profiles.push({id:CONFIG.actorIds.C,display_name:'Shared adult'});
 f.state.rows.family_account_memberships.push({id:id(302),profile_id:CONFIG.actorIds.C,family_profile_id:FA,role:'ADULT'});
 return {...f,communityPayload,collect:collectorFor(f.client),rawCommunity:options=>f.raw(RPC,options)};
}
export async function buildNativePayload(){
 const f=createDeviceFixture();try{
  await f.login();const value=await f.collect(CONFIG.actorIds.A);
  assert.equal(value.export_manifest.schema_version,6);assert.equal(Object.keys(value.export_manifest.table_counts).length,68);
  for(const [payload,names] of [[f.communityPayload,Object.keys(f.communityPayload.table_counts)],[f.billingPayload,Object.keys(f.billingPayload.table_counts)],[f.payload,['push_devices','push_deliveries']]])
   for(const name of names)assert.deepEqual(value[name],payload[name]);
  for(const name of ['community_circles','billing_daily_usage','push_devices','push_deliveries'])assert.equal(value[name].length,1005);
  assert.ok(!/PRIVATE_|PRIVATE_SENTINEL|scope_memberships|invite_code/.test(JSON.stringify(value)));
  assert.equal(f.calls.filter(c=>c.path===RPC).length,1);
  value.exported_at='2026-12-13T06:30:00.000Z';return value;
 }finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
}
export const fixtureFor=label=>createDeviceFixture({payload:pushEnvelope(CONFIG.actorIds[label],1),
 billingPayload:billingEnvelope(CONFIG.actorIds[label],1),communityPayload:communityEnvelope(CONFIG.actorIds[label],1)});
