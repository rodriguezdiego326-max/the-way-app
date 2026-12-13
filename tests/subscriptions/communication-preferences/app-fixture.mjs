import {createDeviceFixture,CONFIG,formerHouseholdEnvelope} from '../staging-export/former-household/device-offline.mjs';
import {communityEnvelope} from '../staging-export/community/device-offline.mjs';
import {billingEnvelope} from '../staging-export/billing/device-offline.mjs';
import {pushEnvelope} from '../staging-export/push/device-offline.mjs';
import {collectorFor} from './collector.mjs';
export {CONFIG,formerHouseholdEnvelope,communityEnvelope,billingEnvelope,pushEnvelope};
export const RPC='/rest/v1/rpc/export_my_communication_preferences_v1';
export const preferenceEnvelope=label=>({schema_version:1,communication_preferences:(label==='A'?[['email',false],['in_app',false],['push',true]]:label==='B'?[['email',true]]:[]).map(([channel,opted_in])=>({channel,opted_in,updated_at:'2026-12-01T12:00:00+00:00'}))});
export function fixtureFor(label='A',options={}) {
 const actor=CONFIG.actorIds[label];
 const f=createDeviceFixture({payload:pushEnvelope(actor,1),billingPayload:billingEnvelope(actor,1),communityPayload:communityEnvelope(actor,1),formerHouseholdPayload:formerHouseholdEnvelope(actor,3),preferencePayload:preferenceEnvelope(label),...options});
 return {...f,collect:collectorFor(f.client)};
}

export async function buildNativePayload(){
 const actor=CONFIG.actorIds.A;
 const f=fixtureFor('A',{payload:pushEnvelope(actor,1005),billingPayload:billingEnvelope(actor,1005),communityPayload:communityEnvelope(actor,1005),formerHouseholdPayload:formerHouseholdEnvelope(actor,1005)});
 try{await f.login();const value=await f.collect(actor);value.exported_at='2026-12-13T12:59:00.000Z';return value;}
 finally{await f.client.auth.signOut({scope:'local'});}
}
