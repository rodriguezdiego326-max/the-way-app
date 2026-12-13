// TEST ONLY: PGlite with synthetic Auth. Never imported by a hosted installer/runner.
import {existingFixture,INPUT,record} from '../personal/hosted-offline-fixture.mjs';
import {buildPersonalHostedPacket} from '../../../../scripts/prepare-staging-personal-hosted.mjs';
import {buildPushHostedPacket} from '../../../../scripts/prepare-staging-push-hosted.mjs';
import {fingerprintsQuery as pushFingerprints} from '../push/hosted-model.mjs';
import {mirrorProviderDefaults} from './sql-fixture.mjs';
import {fingerprintsQuery} from './hosted-model.mjs';
export {INPUT};
export async function existingV4(){
 const {db,baseline:personalBaseline}=await existingFixture();
 try{
  const source='b'.repeat(40),options={record,personalBaseline};
  await db.exec(buildPersonalHostedPacket(INPUT,personalBaseline,source,{record}).sql);
  const pushBaseline={capturedAtUtc:new Date().toISOString(),fingerprints:(await db.query(pushFingerprints())).rows};
  await db.exec(buildPushHostedPacket(INPUT,pushBaseline,source,options).sql);
  await mirrorProviderDefaults(db);
  const baseline={capturedAtUtc:new Date().toISOString(),fingerprints:(await db.query(fingerprintsQuery())).rows};
  return {db,baseline,options};
 }catch(e){await db.close();throw e;}
}
