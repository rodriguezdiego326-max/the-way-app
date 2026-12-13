// Generate reviewed staging-only schema, fixture and verification. No network.
import {buildCommunityExportSchema,project,purpose} from './assemble-staging-community-export.mjs';
import {buildCommunityFixture,baselineGuard,desiredExpression,actorGuard,RELATIONS,TABLES,EXPIRED} from '../tests/subscriptions/staging-export/community/hosted-model.mjs';
import {read,hash,requireThat,LABELS} from '../tests/subscriptions/staging-export/hosted/model.mjs';
export function buildCommunityHostedPacket(input,baseline,sourceCommit,options={}){
 requireThat(/^[a-f0-9]{40}$/.test(sourceCommit));const schema=buildCommunityExportSchema(),fixture=buildCommunityFixture(input,baseline,options);
 const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';SET LOCAL TimeZone='UTC';SET LOCAL statement_timeout='45s';SET LOCAL lock_timeout='3s';`;
 const triggers=`IF EXISTS(SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgrelid=ANY(ARRAY[${TABLES.map(t=>`'${t}'::regclass`).join(',')}])) THEN RAISE EXCEPTION 'a17_community_unreviewed_trigger'; END IF;`;
 const roleBody=read('supabase/migrations/20261116074613_build155_app_owner_church_access_admin.sql').split('CREATE OR REPLACE FUNCTION public.get_app_admin_role()')[1].match(/AS \$\$([\s\S]*?)\$\$;/)[1];
 const roleGuard=`IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid='public.get_app_admin_role()'::regprocedure AND p.prosecdef AND p.provolatile='s' AND p.pronargs=0 AND p.prorettype='text'::regtype AND p.proowner='postgres'::regrole AND p.proconfig=ARRAY['search_path=""'] AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${hash(roleBody)}') THEN RAISE EXCEPTION 'a17_community_role_authority_drift'; END IF;`;
 const inactive=`IF statement_timestamp()<='${EXPIRED}'::timestamptz OR EXISTS(SELECT FROM private.app_admins WHERE active)
 OR EXISTS(SELECT FROM public.family_invitations WHERE expires_at>statement_timestamp() OR revoked_at IS NULL)
 OR EXISTS(SELECT FROM billing_candidate.family_adult_eligibility WHERE expires_at>statement_timestamp())
 THEN RAISE EXCEPTION 'a17_community_fixture_active'; END IF;`;
 const compare=TABLES.map(t=>`IF EXISTS(SELECT FROM ((SELECT * FROM ${t} EXCEPT ${desiredExpression(t,fixture)}) UNION ALL (${desiredExpression(t,fixture)} EXCEPT SELECT * FROM ${t})) mismatch) THEN RAISE EXCEPTION 'a17_community_fixture_changed'; END IF;`).join('\n');
 // Installation still requires zero role records. After seeding, exactly the
 // two independently specified inactive rows are allowed; no active role.
 const post=schema.body.slice(schema.body.indexOf('DO $post$ BEGIN')).replace('OR EXISTS(SELECT FROM private.app_admins)','OR EXISTS(SELECT FROM private.app_admins WHERE active)');
 requireThat(post.startsWith('DO $post$ BEGIN'));
 const verifyBody=post+`\nDO $fixture$ BEGIN ${actorGuard(input)} ${baselineGuard(baseline,{seeded:true})} ${triggers} ${roleGuard} ${inactive} ${compare}
 IF (SELECT count(*) FROM pg_proc WHERE (pronamespace='public'::regnamespace AND proname='export_my_community_records_v1') OR (pronamespace='private'::regnamespace AND proname='community_export_records_v1'))<>2 THEN RAISE EXCEPTION 'a17_community_rpc_overload'; END IF;
 END $fixture$; SELECT 'a17_community_fixture_verified'::text classification,68 categories,517 allowed_fields;`;
 const locks=`LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${RELATIONS.join(',')} IN SHARE ROW EXCLUSIVE MODE;`;
 const body=settings+'\n'+locks+`\nDO $before$ BEGIN ${actorGuard(input)} ${baselineGuard(baseline)} ${triggers} ${roleGuard} END $before$;\n`+schema.body+'\n'+TABLES.map(t=>`INSERT INTO ${t} ${desiredExpression(t,fixture)};`).join('\n')+'\n'+verifyBody;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n',verifySql='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'+settings+'\n'+verifyBody+'\nCOMMIT;\n';
 // Optional disposal of only these exact synthetic rows; keep export functions.
 // Caller must first end every test session. Fingerprints protect original rows.
 const cleanupSql='BEGIN;\n'+settings+'\n'+locks+'\n'+verifyBody+'\n'+[...TABLES].reverse().map(t=>`DELETE FROM ${t};`).join('\n')+`\nDO $after$ BEGIN ${actorGuard(input)} ${baselineGuard(baseline)} END $after$;\nCOMMIT;\n`;
 requireThat(Buffer.byteLength(sql)<950000&&Buffer.byteLength(cleanupSql)<1900000,'source_changed');
 const canonicalInput={projectRef:input.projectRef,actorIds:Object.fromEntries(LABELS.map(a=>[a,input.actorIds[a]])),nonce:input.nonce};
 return {sql,body,verifySql,verifyBody,cleanupSql,settings,expected:fixture.expected,manifest:{schemaVersion:6,projectRef:project,sourceCommit,inputSha256:hash(JSON.stringify(canonicalInput)),baselineSha256:hash(JSON.stringify(baseline)),schemaSqlSha256:schema.manifest.sqlSha256,applySqlSha256:hash(sql),verifySqlSha256:hash(verifySql),cleanupSqlSha256:hash(cleanupSql),expectedSha256:hash(JSON.stringify(fixture.expected)),preservedRelations:RELATIONS.length-TABLES.length,preservedRows:baseline.fingerprints.reduce((n,r)=>n+r.rows,0),newRows:Object.values(fixture.raw).reduce((n,r)=>n+r.length,0),seededTables:TABLES,allRoleRowsInactive:true,allInvitationsExpiredAndRevoked:true,authWrites:false,categories:68,allowedFields:517,counts:Object.fromEntries(LABELS.map(a=>[a,Object.values(fixture.expected[a]).reduce((n,r)=>n+r.length,0)])),fullA17Pass:false}};
}
