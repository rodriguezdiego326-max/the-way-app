// Synthetic SDK/device fixture; no hosted data, credentials or HTTP connections.
import assert from 'node:assert/strict';
import {createDeviceFixture as pushFixture,pushEnvelope,CONFIG} from '../push/device-offline.mjs';
import {collectorFor} from './collector.mjs';
export {CONFIG};
export const RPC='/rest/v1/rpc/export_my_billing_records_v1';
export function billingEnvelope(actor=CONFIG.actorIds.A,n=1005){
 const stamp='2026-01-01T00:00:00+00:00',expired='2026-01-02T00:00:00+00:00';
 const original_transaction_id='910000000000000000001',transaction_id='920000000000000000001';
 const rows={
  billing_adult_review_requests:[{requested_at:stamp,state:'declined',reviewed_at:stamp}],
  billing_adult_review_audit:[{action:'declined',recorded_at:stamp}],
  billing_adult_eligibility:[{verified_at:stamp,expires_at:expired}],
  billing_daily_usage:Array.from({length:n},(_,i)=>({day_utc:new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10),feature:'ask',used:i+1})),
  billing_family_seats:[{participant_role:'purchaser',state:'revoked',created_at:stamp,expires_at:expired,accepted_at:stamp,revoked_at:expired}],
  billing_purchase_lineages:[{original_transaction_id}],
  billing_transaction_ownership:[{original_transaction_id,transaction_id}],
  billing_observations:[{original_transaction_id,transaction_id,observed_at:stamp,signed_at:stamp,product_id:'com.rfgforge.solapath.plus.monthly',apple_status:2,expires_at:expired,eligible:false,environment:'Production'}],
  billing_grace_evidence:[{original_transaction_id,observed_at:stamp,renewal_signed_at:stamp,grace_expires_at:expired,paid_renewal:true}],
  billing_notifications:[{original_transaction_id,transaction_id,environment:'Production',notification_type:'EXPIRED',signed_at:stamp,received_at:stamp,state:'completed'}],
  billing_notification_reviews:[{original_transaction_id,transaction_id,reason:'review',recorded_at:stamp}],
  billing_refresh_jobs:[{original_transaction_id,state:'review'}],
 };
 return{schema_version:1,profile_id:actor,table_counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length])),...rows};
}
export function createDeviceFixture({billingPayload=billingEnvelope(),...options}={}){
 const f=pushFixture({...options,billingPayload});
 return{...f,billingPayload,collect:collectorFor(f.client),rawBilling:options=>f.raw(RPC,options)};
}
export async function buildNativePayload(){
 const f=createDeviceFixture({payload:pushEnvelope()});try{
  await f.login();const value=await f.collect(CONFIG.actorIds.A);
  assert.equal(value.export_manifest.schema_version,5);assert.equal(Object.keys(value.export_manifest.table_counts).length,62);
  for(const name of Object.keys(f.billingPayload.table_counts))assert.deepEqual(value[name],f.billingPayload[name]);
  assert.deepEqual(value.push_devices,f.payload.push_devices);assert.deepEqual(value.push_deliveries,f.payload.push_deliveries);
  assert.equal(value.billing_daily_usage.length,1005);assert.ok(!/PRIVATE_|PRIVATE_SENTINEL/.test(JSON.stringify(value)));
  assert.equal(f.calls.filter(c=>c.path===RPC).length,1);
  value.exported_at='2026-12-12T19:00:00.000Z';return value;
 }finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
}
