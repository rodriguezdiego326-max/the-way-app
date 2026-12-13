import {combinedExport} from '../transcription-cleanup/combined-v9.mjs';
import {fixtureFor as preferenceFixture,CONFIG,formerHouseholdEnvelope,communityEnvelope,billingEnvelope,pushEnvelope} from '../communication-preferences/app-fixture.mjs';
import {collectorFor} from './collector.mjs';
export {CONFIG,formerHouseholdEnvelope,communityEnvelope,billingEnvelope,pushEnvelope};
export const RPC='/rest/v1/rpc/export_my_communication_email_history_v1';
export const emailHistoryEnvelope=label=>({schema_version:1,
 communication_email_enrollments:label==='C'?[]:[{enrolled_at:'2026-12-01T12:00:00+00:00',revoked_at:label==='B'?'2026-12-02T12:00:00+00:00':null}],
 communication_email_unsubscribe_tests:label==='C'?[]:[{issued_at:'2026-12-01T12:00:00+00:00',expires_at:'2026-12-03T12:00:00+00:00',used_at:label==='B'?'2026-12-02T12:00:00+00:00':null}]});
export function fixtureFor(label='A',options={}){
 const f=preferenceFixture(label,{emailHistoryPayload:emailHistoryEnvelope(label),...options});
 return {...f,collect:collectorFor(f.client)};
}

export async function buildNativePayload(){
 const actor=CONFIG.actorIds.A;
 const f=fixtureFor('A',{payload:pushEnvelope(actor,1005),billingPayload:billingEnvelope(actor,1005),communityPayload:communityEnvelope(actor,1005),formerHouseholdPayload:formerHouseholdEnvelope(actor,1005)});
 try{await f.login();const value=await combinedExport(f,actor,CONFIG.actorIds.B);value.exported_at='2026-12-13T13:31:00.000Z';return value;}
 finally{await f.client.auth.signOut({scope:'local'});}
}
