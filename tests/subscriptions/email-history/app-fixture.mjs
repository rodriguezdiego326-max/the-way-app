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
