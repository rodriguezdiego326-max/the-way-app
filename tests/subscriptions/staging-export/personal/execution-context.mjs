import {isDeepStrictEqual} from 'node:util';
import {read,hash,PROJECT,requireThat} from '../hosted/model.mjs';
export {REPOSITORY,BRANCH,WORKFLOW} from '../hosted/execution-context.mjs';
import {validateExecution as originalExecution} from '../hosted/execution-context.mjs';
export const INSTALLATION_PATH='tests/subscriptions/evidence/A17-PERSONAL-INSTALLATION-2026-12-12.json';
export const BASELINE_PATH='tests/subscriptions/evidence/A17-PERSONAL-BASELINE-2026-12-12.json';
export const installedPersonalRecord=()=>JSON.parse(read(INSTALLATION_PATH));
export const installedBaseline=()=>JSON.parse(read(BASELINE_PATH));
export const installationDigest=()=>hash(read(INSTALLATION_PATH));
export function validatePersonalInstalled(packet,record=installedPersonalRecord()){
 requireThat(record.schemaVersion===3&&record.projectRef===PROJECT&&record.status==='SCHEMA_AND_FIXTURE_VERIFIED_CLIENT_NOT_RUN'&&record.fullA17Pass===false,'prerequisite_failed');
 for(const field of ['applySqlSha256','verifySqlSha256','expectedSha256','baselineSha256','catalogSha256','schemaSqlSha256','sourceIdentity'])requireThat(isDeepStrictEqual(packet.manifest[field],record.packetReview[field]),'source_changed');
}
export function validateExecution(env,source,clean){
 requireThat(env.GITHUB_JOB==='manual-a17-personal'&&env.SOLAPATH_RUN_A17_PERSONAL==='true'&&env.SOLAPATH_RUN_A17==='false','prerequisite_failed');
 originalExecution({...env,GITHUB_JOB:'manual-a17',SOLAPATH_RUN_A17:'true'},source,clean,'approved_ci');
}
