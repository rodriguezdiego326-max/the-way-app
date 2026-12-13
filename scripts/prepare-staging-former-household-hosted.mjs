// Staging-only additive packet, exact baseline verification, and scoped disposal.
import {buildFormerHouseholdExportSchema,project,purpose} from './assemble-staging-former-household-export.mjs';
import {buildCommunityHostedPacket} from './prepare-staging-community-hosted.mjs';
import {buildFormerHouseholdFixture,desiredExpression} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {RELATIONS} from '../tests/subscriptions/staging-export/community/hosted-model.mjs';
import {hash,requireThat,LABELS} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {buildFormerHouseholdProjection} from '../tests/subscriptions/staging-export/former-household/projection.mjs';
export function buildFormerHouseholdHostedPacket(input,baseline,sourceCommit,options={}){
 requireThat(/^[a-f0-9]{40}$/.test(sourceCommit));
 const prior=buildCommunityHostedPacket(input,baseline,sourceCommit,options),schema=buildFormerHouseholdExportSchema();
 const fixture=buildFormerHouseholdFixture(input,baseline,options),desired=desiredExpression(fixture);
 const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';SET LOCAL TimeZone='UTC';SET LOCAL statement_timeout='45s';SET LOCAL lock_timeout='3s';`;
 const locks=`LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${RELATIONS.join(',')} IN SHARE ROW EXCLUSIVE MODE;`;
 const newIds=`SELECT id FROM (${desired}) desired`;
 const filtered=`SELECT * FROM public.family_invitations WHERE id NOT IN (${newIds})`;
 requireThat(prior.verifyBody.split('SELECT * FROM public.family_invitations').length===3,'source_changed');
 const retained=prior.verifyBody.replaceAll('SELECT * FROM public.family_invitations',filtered);
 const projection=buildFormerHouseholdProjection(),post=schema.body.slice(schema.body.indexOf(projection)+projection.length);
 requireThat(post.includes('DO $new$ BEGIN'),'source_changed');
 const verifyBody=retained+'\n'+post+`\nDO $added$ BEGIN
 IF EXISTS(SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgrelid='public.family_invitations'::regclass)
 OR EXISTS(SELECT FROM ((SELECT * FROM public.family_invitations WHERE id IN (${newIds}) EXCEPT ${desired})
 UNION ALL (${desired} EXCEPT SELECT * FROM public.family_invitations WHERE id IN (${newIds}))) mismatch)
 THEN RAISE EXCEPTION 'a17_former_household_fixture_changed';END IF;
 END $added$;SELECT 'a17_former_household_fixture_verified'::text classification,69 categories,520 allowed_fields,1017 new_rows;`;
 const body=settings+'\n'+locks+'\n'+prior.verifyBody+'\n'+schema.body+
 `\nINSERT INTO public.family_invitations ${desired};\n`+verifyBody;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n',verifySql='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'+settings+'\n'+verifyBody+'\nCOMMIT;\n';
 const cleanupSql='BEGIN;\n'+settings+'\n'+locks+'\n'+verifyBody+`\nDELETE FROM public.family_invitations WHERE id IN (${newIds});\n`+prior.verifyBody+'\nCOMMIT;\n';
 requireThat([sql,verifySql,cleanupSql].every(s=>Buffer.byteLength(s)<950000),'source_changed');
 return {sql,body,verifySql,verifyBody,cleanupSql,settings,expected:fixture.expected,priorExpected:fixture.priorExpected,manifest:{
 schemaVersion:7,projectRef:project,sourceCommit,inputSha256:prior.manifest.inputSha256,baselineSha256:prior.manifest.baselineSha256,
 schemaSqlSha256:schema.manifest.sqlSha256,applySqlSha256:hash(sql),verifySqlSha256:hash(verifySql),cleanupSqlSha256:hash(cleanupSql),
 expectedSha256:hash(JSON.stringify(fixture.expected)),preservedRelations:RELATIONS.length,preservedRows:prior.manifest.preservedRows+prior.manifest.newRows,
 newRows:fixture.raw.length,seededTables:['public.family_invitations'],allInvitationsExpiredAndRevoked:true,v6ExportsUnchanged:true,authWrites:false,
 categories:69,allowedFields:520,counts:Object.fromEntries(LABELS.map(a=>[a,Object.values(fixture.expected[a]).reduce((n,r)=>n+r.length,0)])),fullA17Pass:false}};
}
