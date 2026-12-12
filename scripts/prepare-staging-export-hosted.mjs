// Offline packaging only. Reviewed SQL inserts application fixtures, never Auth rows.
import {mkdirSync,realpathSync,readdirSync,writeFileSync} from 'node:fs';
import {relative,isAbsolute,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {authorityQuery} from './assemble-staging-export-schema.mjs';
import {readExportFile} from './check-staging-export-file.mjs';
import {ROOT,PROJECT,FIXTURE,LABELS,EMAILS,SHA,read,hash,requireThat,buildFixture,sourceIdentity} from '../tests/subscriptions/staging-export/hosted/model.mjs';
const snapshotPath='tests/subscriptions/evidence/A17-INSTALLED-CATALOG-2026-12-11.json';
const deploymentPath='tests/subscriptions/evidence/A17-SCHEMA-DEPLOYMENT-2026-12-11.json';
const literal=x=>"'"+x.replaceAll("'","''")+"'";
const rowOrder=['profiles','family_profiles','family_account_memberships','family_members','family_walks','family_prayers',
  'walks','church_profiles','sermons','memories','prayers','walk_reflections','ask_conversations','ask_messages',
  'reach_people','reach_conversations','sermon_notes','legacy_life_seasons','legacy_events','legacy_letters',
  'legacy_milestones','legacy_testimony','legacy_scripture_refs','legacy_year_reviews'];
export function buildHostedPacket(input,sourceCommit) {
  requireThat(SHA.test(sourceCommit));
  requireThat(hash(read(snapshotPath))==='1475b1d39979592b1fdcfc89f2170ae0c1fbb4150ae1deba88c4fd286d43e519','source_changed');
  requireThat(hash(read(deploymentPath))==='bf32efa5a1000be9effd7513ef09ea6bf6d7802faf3c387fdc7d5a8d05352cf9','source_changed');
  const snapshot=JSON.parse(read(snapshotPath)),deployment=JSON.parse(read(deploymentPath));
  const fixture=buildFixture(input),tables=snapshot.catalog.tables;
  const expectedCatalog=structuredClone(tables);
  for(const table of expectedCatalog)table.foreign_keys.sort((a,b)=>{
    const key=x=>[x.column,x.target_schema,x.target_table,x.target_column].join('\0');return key(a)<key(b)?-1:key(a)>key(b)?1:0;
  });
  const catalog=read('tests/subscriptions/staging-export/catalog-query.sql').trim().replace(/;$/,'')
    .replace('order by a.attname)','order by a.attname,rn.nspname,rc.relname,ra.attname)');
  const authorities=deployment.hosted.finalReadiness.functions;
  const guard=`
IF current_user <> 'postgres'
 OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${PROJECT}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${FIXTURE}'
 THEN RAISE EXCEPTION 'a17_fixture_target_required'; END IF;
IF (SELECT inventory->'tables' FROM (${catalog}) i) IS DISTINCT FROM ${literal(JSON.stringify(expectedCatalog))}::jsonb
 THEN RAISE EXCEPTION 'a17_fixture_catalog_drift'; END IF;
IF (${authorityQuery(authorities.map(f=>f.signature))}) IS DISTINCT FROM ${literal(JSON.stringify(authorities))}::jsonb
 OR (SELECT encode(extensions.digest(prosrc,'sha256'),'hex') FROM pg_proc WHERE oid='private.staging_export_actor()'::regprocedure)
 IS DISTINCT FROM '${deployment.hosted.postInstall.helper.body_sha256}'
 THEN RAISE EXCEPTION 'a17_fixture_authority_drift'; END IF;
IF (SELECT p.prosecdef AND pg_get_userbyid(p.proowner)='postgres' AND p.proconfig=ARRAY['search_path=""']
 AND p.provolatile='s' AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND p.prorettype='uuid'::regtype
 AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
 AND has_function_privilege('authenticated',p.oid,'EXECUTE') FROM pg_proc p WHERE p.oid='private.staging_export_actor()'::regprocedure) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'a17_fixture_helper_acl_drift'; END IF;
IF public.billing_release_enabled() IS DISTINCT FROM false
 OR (SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton) IS DISTINCT FROM false
 OR (SELECT enabled FROM billing_candidate.grace_config WHERE singleton) IS DISTINCT FROM false
 OR (SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'a17_fixture_controls_enabled'; END IF;
IF to_regclass('cron.job') IS NOT NULL OR EXISTS(SELECT FROM pg_trigger WHERE NOT tgisinternal
 AND (tgrelid='auth.users'::regclass OR tgrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','billing_candidate'))))
 THEN RAISE EXCEPTION 'a17_fixture_side_effect_wiring'; END IF;
`;
  const actors=LABELS.map(label=>({id:input.actorIds[label],email:EMAILS[label]}));
  const noData=tables.filter(t=>t.kind==='r'&&!t.table.endsWith('_config')&&t.table!=='usage_limits');
  const pre=`DO $a17_pre$ BEGIN ${guard}
IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM auth.users u JOIN jsonb_to_recordset(${literal(JSON.stringify(actors))}::jsonb) x(id uuid,email text) ON u.id=x.id AND u.email=x.email
 WHERE u.role='authenticated' AND u.email_confirmed_at IS NOT NULL AND u.last_sign_in_at IS NULL
 AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND NOT u.is_anonymous)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 THEN RAISE EXCEPTION 'a17_three_fresh_provider_users_required'; END IF;
${noData.map(t=>`IF EXISTS(SELECT FROM ${t.schema}.${t.table}) THEN RAISE EXCEPTION 'a17_fixture_existing_data'; END IF;`).join('\n')}
END $a17_pre$;`;
  const inserts=rowOrder.map(table=>{
    const rows=fixture.raw[table],columns=Object.keys(rows[0]);
    const known=tables.find(t=>t.schema==='public'&&t.table===table);
    const types=columns.map(c=>{const col=known.columns.find(x=>x.name===c);requireThat(col&&/^[a-z0-9 (),]+(?:\[\])?$/.test(col.type),'source_changed');return c+' '+col.type;});
    return `INSERT INTO public.${table}(${columns.join(',')}) SELECT ${columns.join(',')} FROM jsonb_to_recordset(${literal(JSON.stringify(rows))}::jsonb) AS fixture(${types.join(',')});`;
  });
  // Independent verification includes every seeded column, not the export's projection.
  const comparisons=rowOrder.map(table=>{
    const rows=fixture.raw[table],columns=Object.keys(rows[0]),known=tables.find(t=>t.schema==='public'&&t.table===table);
    const types=columns.map(c=>c+' '+known.columns.find(x=>x.name===c).type).join(',');
    // Equal counts + unique primary IDs + every actual tuple in expected proves equality.
    requireThat(new Set(rows.map(r=>r.id)).size===rows.length);
    return `IF (SELECT count(*) FROM public.${table})<>${rows.length} OR EXISTS(
      SELECT ${columns.join(',')} FROM public.${table} EXCEPT SELECT ${columns.join(',')} FROM jsonb_to_recordset(${literal(JSON.stringify(rows))}::jsonb) AS wanted(${types}))
      THEN RAISE EXCEPTION 'a17_seeded_values_mismatch'; END IF;`;
  });
  const verify=`DO $a17_verify$ BEGIN ${guard}
IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM auth.users u JOIN jsonb_to_recordset(${literal(JSON.stringify(actors))}::jsonb) x(id uuid,email text) ON u.id=x.id AND u.email=x.email
 WHERE u.role='authenticated' AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND NOT u.is_anonymous)<>3
 THEN RAISE EXCEPTION 'a17_provider_identity_drift'; END IF;
${comparisons.join('\n')}
${noData.filter(t=>t.schema!=='public'||!rowOrder.includes(t.table)).map(t=>`IF EXISTS(SELECT FROM ${t.schema}.${t.table}) THEN RAISE EXCEPTION 'a17_unrelated_fixture_state'; END IF;`).join('\n')}
IF EXISTS(SELECT FROM private.app_admins) OR EXISTS(SELECT FROM billing_candidate.family_adult_eligibility)
 THEN RAISE EXCEPTION 'a17_privileged_fixture_state'; END IF;
END $a17_verify$;\nSELECT 'a17_fixture_values_verified'::text AS classification,
  (SELECT count(*)::int FROM auth.users) AS users,
  (SELECT count(*)::int FROM auth.sessions) AS sessions,
  (SELECT count(*)::int FROM auth.refresh_tokens) AS refresh_token_rows,
  (SELECT count(*)::int FROM auth.mfa_factors) AS mfa_factors;`;
  const lock=tables.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table);
  const settings="SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='45s'; SET LOCAL TimeZone='UTC';";
  const body=`${settings}\nLOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${lock.join(',')} IN SHARE ROW EXCLUSIVE MODE;\n${pre}\n${inserts.join('\n')}\n${verify}\n`;
  const sql='-- STAGING ONLY. Bind the management project independently and supply both required local settings.\nBEGIN;\n'+body+'COMMIT;\n';
  const verifySql='-- Read-only verification; supply the same staging identity/purpose assertions.\nBEGIN READ ONLY;\n'+settings+'\n'+verify+'\nCOMMIT;\n';
  const manifest={schemaVersion:1,fixtureId:FIXTURE,projectRef:PROJECT,sourceCommit,input,sourceIdentity:sourceIdentity(),
    seedSqlSha256:hash(sql),verifySqlSha256:hash(verifySql),expectedSha256:hash(JSON.stringify(fixture.expected)),
    expectedCounts:Object.fromEntries(LABELS.map(a=>[a,Object.fromEntries(Object.entries(fixture.expected[a]).map(([t,r])=>[t,r.length]))])),
    automaticApply:false,callerSettingsProveProjectIdentity:false,fullA17Pass:false};
  return {manifest,sql,verifySql,body,expected:fixture.expected};
}
export function canonicalJson(raw){const v=JSON.parse(raw);requireThat(raw===JSON.stringify(v,null,2)+'\n');return v;}
export function outsideDirectory(path){
  requireThat(isAbsolute(path),'output_directory_invalid');
  const real=realpathSync(path),r=relative(realpathSync(ROOT),real);
  requireThat(r==='..'||r.startsWith('../'),'output_directory_invalid');return real;
}
export function writePacket(input,out,commit){
  const packet=buildHostedPacket(input,commit);requireThat(isAbsolute(out),'output_directory_invalid');outsideDirectory(dirname(out));
  mkdirSync(out,{recursive:true,mode:0o700});
  const dir=outsideDirectory(out);requireThat(readdirSync(dir).length===0,'output_directory_invalid');
  for(const [name,data] of Object.entries({'seed.sql':packet.sql,'verify.sql':packet.verifySql,
    'manifest.json':JSON.stringify(packet.manifest,null,2)+'\n','expected.json':JSON.stringify(packet.expected,null,2)+'\n'})){
    writeFileSync(dir+'/'+name,data,{flag:'wx',mode:0o600});
  }
  return {status:'PREPARED_NOT_APPLIED',files:4,fullA17Pass:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{requireThat(process.argv.length===4);requireThat(execFileSync('git',['status','--porcelain'],{cwd:ROOT,encoding:'utf8'})==='','source_changed');
    const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim();
    console.log(JSON.stringify(writePacket(canonicalJson(readExportFile(process.argv[2])),process.argv[3],commit)));
  }catch{console.error('a17_hosted_packet_blocked');process.exitCode=1;}
}
