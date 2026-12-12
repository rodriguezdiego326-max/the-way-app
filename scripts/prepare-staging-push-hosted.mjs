// Atomic staging schema/fixture packet and independent read-only verifier.
import {buildPushExportSchema,project,purpose} from './assemble-staging-push-export.mjs';
import {buildPushFixture,desiredSql,preserveGuard,actorGuard,inputDigest,RELATIONS} from '../tests/subscriptions/staging-export/push/hosted-model.mjs';
import {hash,requireThat} from '../tests/subscriptions/staging-export/hosted/model.mjs';
export function buildPushHostedPacket(input,baseline,sourceCommit,options={}){
 requireThat(/^[a-f0-9]{40}$/.test(sourceCommit));
 const schema=buildPushExportSchema(),expected=buildPushFixture(input,options),preserve=preserveGuard(baseline),desired=desiredSql(input);
 const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';SET LOCAL TimeZone='UTC';SET LOCAL statement_timeout='45s';SET LOCAL lock_timeout='3s';`;
 const post=schema.body.slice(schema.body.indexOf('DO $post$ DECLARE'));requireThat(post.startsWith('DO $post$ DECLARE'));
 const compare=['push_devices','push_deliveries'].map(t=>`IF EXISTS(${desired} SELECT FROM ((SELECT * FROM public.${t} EXCEPT SELECT * FROM wanted_${t.slice(5)} ) UNION ALL (SELECT * FROM wanted_${t.slice(5)} EXCEPT SELECT * FROM public.${t})) mismatch) THEN RAISE EXCEPTION 'a17_push_fixture_changed'; END IF;`).join('\n');
 const verifyBody=post+`\nDO $fixture$ BEGIN ${actorGuard(input)} ${preserve} ${compare}
 IF (SELECT count(*) FROM public.push_devices)<>1007 OR (SELECT count(*) FROM public.push_deliveries)<>1009 OR EXISTS(SELECT FROM public.push_devices WHERE enabled)
 THEN RAISE EXCEPTION 'a17_push_fixture_counts'; END IF;
 END $fixture$;\nSELECT 'a17_push_fixture_verified'::text classification,1007 registrations,1009 deliveries,50 categories;`;
 const body=settings+`\nLOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${RELATIONS.join(',')} IN SHARE ROW EXCLUSIVE MODE;
 DO $before$ BEGIN ${actorGuard(input)} ${preserve} END $before$;\n`+schema.body+`\n${desired} INSERT INTO public.push_devices SELECT * FROM wanted_devices;\n${desired} INSERT INTO public.push_deliveries SELECT * FROM wanted_deliveries;\n`+verifyBody;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n',verifySql='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'+settings+'\n'+verifyBody+'\nCOMMIT;\n';
 requireThat(Buffer.byteLength(sql)<950000,'source_changed');
 return {sql,body,verifySql,verifyBody,settings,expected,manifest:{schemaVersion:4,projectRef:project,sourceCommit,inputSha256:inputDigest(input),baselineSha256:hash(JSON.stringify(baseline)),schemaSqlSha256:schema.manifest.sqlSha256,applySqlSha256:hash(sql),verifySqlSha256:hash(verifySql),expectedSha256:hash(JSON.stringify(expected)),preservedRelations:70,preservedRows:baseline.fingerprints.reduce((n,r)=>n+r.rows,0),newRegistrations:1007,newDeliveries:1009,allRegistrationsDisabled:true,authWrites:false,categories:50,counts:{A:3062,B:50,C:50},fullA17Pass:false}};
}
