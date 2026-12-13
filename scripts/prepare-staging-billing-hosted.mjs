// Reviewed staging package. The module generates SQL only; it never applies it.
import {buildBillingExportSchema,project,purpose} from './assemble-staging-billing-export.mjs';
import {buildBillingFixture,desiredExpression,preserveGuard,actorGuard,RELATIONS,PRESERVED,TABLES,EXPIRED} from '../tests/subscriptions/staging-export/billing/hosted-model.mjs';
import {hash,requireThat,LABELS} from '../tests/subscriptions/staging-export/hosted/model.mjs';
export function buildBillingHostedPacket(input,baseline,sourceCommit,options={}){
 requireThat(/^[a-f0-9]{40}$/.test(sourceCommit));
 const schema=buildBillingExportSchema(),fixture=buildBillingFixture(input,options);
 const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';SET LOCAL TimeZone='UTC';SET LOCAL statement_timeout='45s';SET LOCAL lock_timeout='3s';`;
 const post=schema.body.slice(schema.body.indexOf('DO $post$ BEGIN'));requireThat(post.startsWith('DO $post$ BEGIN'));
 const triggers=`IF EXISTS(SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgrelid=ANY(ARRAY[${TABLES.map(t=>`'billing_candidate.${t}'::regclass`).join(',')}])) THEN RAISE EXCEPTION 'a17_billing_unreviewed_trigger'; END IF;`;
 const inactive=`IF statement_timestamp()<='${EXPIRED}'::timestamptz OR EXISTS(SELECT FROM billing_candidate.family_adult_eligibility WHERE expires_at>statement_timestamp())
 OR EXISTS(SELECT FROM billing_candidate.observations WHERE eligible) OR EXISTS(SELECT FROM billing_candidate.family_seats WHERE state<>'revoked')
 OR EXISTS(SELECT FROM billing_candidate.refresh_jobs WHERE state<>'review') OR EXISTS(SELECT FROM billing_candidate.notification_inbox WHERE state NOT IN ('completed','review'))
 THEN RAISE EXCEPTION 'a17_billing_fixture_not_inactive'; END IF;`;
 const compare=TABLES.map(t=>`IF EXISTS(SELECT FROM ((SELECT * FROM billing_candidate.${t} EXCEPT ${desiredExpression(t,fixture)}) UNION ALL (${desiredExpression(t,fixture)} EXCEPT SELECT * FROM billing_candidate.${t})) mismatch) THEN RAISE EXCEPTION 'a17_billing_fixture_changed'; END IF;`).join('\n');
 const verifyBody=post+`\nDO $fixture$ BEGIN ${actorGuard(input)} ${preserveGuard(baseline)} ${triggers} ${inactive} ${compare}
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_billing_records_v1')<>1 THEN RAISE EXCEPTION 'a17_billing_rpc_overload'; END IF;
 END $fixture$;\nSELECT 'a17_billing_fixture_verified'::text classification,62 categories,488 allowed_fields;`;
 const body=settings+`\nLOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${RELATIONS.join(',')} IN SHARE ROW EXCLUSIVE MODE;
 DO $before$ BEGIN ${actorGuard(input)} ${preserveGuard(baseline,{all:true})} ${triggers} END $before$;\n`+schema.body+'\n'+TABLES.map(t=>`INSERT INTO billing_candidate.${t} ${desiredExpression(t,fixture)};`).join('\n')+'\n'+verifyBody;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n',verifySql='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'+settings+'\n'+verifyBody+'\nCOMMIT;\n';
 requireThat(Buffer.byteLength(sql)<950000,'source_changed');
 const counts=Object.fromEntries(Object.entries(fixture.expected).map(([a,rows])=>[a,Object.values(rows).reduce((n,r)=>n+r.length,0)]));
 const canonicalInput={projectRef:input.projectRef,actorIds:Object.fromEntries(LABELS.map(a=>[a,input.actorIds[a]])),nonce:input.nonce};
 return {sql,body,verifySql,verifyBody,settings,expected:fixture.expected,manifest:{schemaVersion:5,projectRef:project,sourceCommit,inputSha256:hash(JSON.stringify(canonicalInput)),baselineSha256:hash(JSON.stringify(baseline)),schemaSqlSha256:schema.manifest.sqlSha256,applySqlSha256:hash(sql),verifySqlSha256:hash(verifySql),expectedSha256:hash(JSON.stringify(fixture.expected)),preservedRelations:PRESERVED.length,preservedRows:baseline.fingerprints.reduce((n,r)=>n+r.rows,0),newRows:Object.values(fixture.raw).reduce((n,r)=>n+r.length,0),seededTables:TABLES,allFixtureHistoryInactive:true,authWrites:false,categories:62,allowedFields:488,counts,fullA17Pass:false}};
}
