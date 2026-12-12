// Generates a reviewable atomic staging schema + fixture extension and read-only verifier.
// No provider, Auth, migration or network action is performed by this script.
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync} from 'node:fs';
import {resolve,relative,dirname,sep} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {buildPersonalExportSchema,project,purpose} from './assemble-staging-personal-export.mjs';
import {personalExpectation} from './check-staging-personal-export-file.mjs';
import {buildHostedPacket} from './prepare-staging-export-hosted.mjs';
import {validateInstalledPacket,installedRecord} from '../tests/subscriptions/staging-export/hosted/execution-context.mjs';
import {read,hash,requireThat,SHA} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {buildPersonalFixture,NEW_TABLES,ORIGINAL_TABLES,FIXTURE_V3,actorGuard,fingerprintGuard,personalSourceIdentity,literal,quote} from '../tests/subscriptions/staging-export/personal/hosted-model.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const catalogPath='tests/subscriptions/staging-export/personal/expected-catalog.json';
export function buildPersonalHostedPacket(input,baseline,sourceCommit,{record=installedRecord()}={}){
 requireThat(SHA.test(sourceCommit));const original=buildHostedPacket(input,sourceCommit);validateInstalledPacket(original.manifest,record);
 const schema=buildPersonalExportSchema(),fixture=buildPersonalFixture(input,baseline,{record});
 const catalogText=read(catalogPath);requireThat(hash(catalogText)===CATALOG_SHA256,'source_changed');
 const catalog=JSON.parse(catalogText).tables;requireThat(catalog.length===71);
 const columns=table=>catalog.find(t=>t.schema==='public'&&t.table===table).columns;
 const insertRows={};for(const table of NEW_TABLES){const allowed=columns(table).map(c=>c.name);insertRows[table]=fixture.raw[table].map(row=>Object.fromEntries(Object.entries(row).filter(([k])=>allowed.includes(k))));}
 const tuples=(table)=>{const rows=insertRows[table],keys=Object.keys(rows[0]);const types=keys.map(k=>{const col=columns(table).find(c=>c.name===k);requireThat(col&&/^[a-z0-9 (),]+(?:\[\])?$/.test(col.type),'source_changed');return k+' '+col.type;});return{rows,keys,types,source:`jsonb_to_recordset(${literal(rows)}) AS wanted(${types.join(',')})`};};
 const inserts=NEW_TABLES.map(table=>{const {keys,source}=tuples(table);return `INSERT INTO public.${table}(${keys.join(',')}) SELECT ${keys.join(',')} FROM ${source};`;});
 const comparisons=NEW_TABLES.map(table=>{const {rows,keys,source}=tuples(table);return `IF (SELECT count(*) FROM public.${table})<>${rows.length} OR EXISTS(SELECT ${keys.join(',')} FROM public.${table} EXCEPT SELECT ${keys.join(',')} FROM ${source}) THEN RAISE EXCEPTION 'a17_v3_extended_fixture_changed'; END IF;`;});
 const catalogQuery=read('tests/subscriptions/staging-export/catalog-query.sql').trim().replace(/;$/,'').replace('order by a.attname) from pg_constraint f','order by a.attname,rn.nspname,rc.relname,ra.attname) from pg_constraint f');
 // Retain the historical authority/control/trigger checks, but compare the reviewed v3 schema.
 const oldCatalog=JSON.parse(read('tests/subscriptions/evidence/A17-INSTALLED-CATALOG-2026-12-11.json')).catalog.tables;
 for(const t of oldCatalog)t.foreign_keys.sort((a,b)=>{const k=v=>[v.column,v.target_schema,v.target_table,v.target_column].join('\0');return k(a)<k(b)?-1:k(a)>k(b)?1:0;});
 const oldLiteral=literal(oldCatalog);requireThat(original.verifySql.split(oldLiteral).length===2,'source_changed');
 const prefix=original.verifySql.slice(original.verifySql.indexOf('DO $a17_verify$ BEGIN')+'DO $a17_verify$ BEGIN'.length,original.verifySql.indexOf('IF (SELECT count(*) FROM auth.users)'));
 requireThat(prefix.includes(oldLiteral));const historicalGuards=prefix.replace(oldLiteral,literal(catalog)).replace(quote('a17-hosted-listed-v1'),quote(purpose));
 const columnGuards=Object.entries(JSON.parse(read('tests/subscriptions/staging-export/personal/projection-contract.json')).categories).map(([table,s])=>{
  const keys=[...new Set([s.key,s.owner,...Object.keys(s.fields)])];return `IF EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid='public.${table}'::regclass AND a.attnum>0 AND NOT a.attisdropped AND
  (has_column_privilege('authenticated',a.attrelid,a.attnum,'SELECT') IS DISTINCT FROM (a.attname=ANY(ARRAY[${keys.map(quote).join(',')}])) OR has_column_privilege('anon',a.attrelid,a.attnum,'SELECT') OR has_column_privilege('service_role',a.attrelid,a.attnum,'SELECT')
  OR has_column_privilege('authenticated',a.attrelid,a.attnum,'INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'a17_v3_column_grant_changed'; END IF;`;
 });
 const verifyBody=`DO $v3_verify$ BEGIN ${historicalGuards}\n${actorGuard(input)}\n${fingerprintGuard(baseline)}\n${comparisons.join('\n')}\n${columnGuards.join('\n')}
 IF EXISTS(SELECT FROM public.circles) THEN RAISE EXCEPTION 'a17_v3_dependency_not_empty'; END IF;
 IF (SELECT inventory->'tables' FROM (${catalogQuery}) c) IS DISTINCT FROM ${literal(catalog)} THEN RAISE EXCEPTION 'a17_v3_catalog_changed'; END IF;
 END $v3_verify$;\nSELECT 'a17_v3_original_and_extended_values_verified'::text AS classification,1072 AS original_rows,80 AS added_rows,48 AS categories;`;
 const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';SET LOCAL TimeZone='UTC';`;
 const locks=`LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${ORIGINAL_TABLES.map(t=>'public.'+t).join(',')} IN SHARE ROW EXCLUSIVE MODE;`;
 const body=settings+'\n'+locks+`\nDO $existing$ BEGIN ${actorGuard(input)} ${fingerprintGuard(baseline)} END $existing$;\n`+schema.body+'\n'+inserts.join('\n')+'\n'+verifyBody;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n',verifySql='BEGIN READ ONLY;\n'+settings+'\n'+verifyBody+'\nCOMMIT;\n';
 requireThat(Buffer.byteLength(sql)<950000,'source_changed');
 const manifest={schemaVersion:3,fixtureId:FIXTURE_V3,projectRef:project,sourceCommit,input,baselineSha256:hash(JSON.stringify(baseline)),catalogSha256:CATALOG_SHA256,
  sourceIdentity:personalSourceIdentity(),schemaSqlSha256:schema.manifest.sqlSha256,applySqlSha256:hash(sql),verifySqlSha256:hash(verifySql),expectedSha256:hash(JSON.stringify(fixture.expected)),
  originalRows:1072,newRows:80,totalRows:1152,categories:48,newTables:28,newSeedTables:27,counts:{A:1052,B:48,C:48},automaticApply:false,authWrites:false,preserveOriginalFixture:true,fullA17Pass:false};
 return{sql,body,verifySql,verifyBody,manifest,expected:fixture.expected,insertRows};
}
export function writePersonalHostedPacket(input,baseline,commit,destination){
 const dir=resolve(destination),parent=realpathSync(dirname(dir)),rel=relative(realpathSync(root),parent);requireThat((rel==='..'||rel.startsWith('..'+sep))&&!existsSync(dir),'configuration_invalid');
 const p=buildPersonalHostedPacket(input,baseline,commit);mkdirSync(dir,{mode:0o700});
 for(const [name,value]of Object.entries({'apply.sql':p.sql,'verify.sql':p.verifySql,'manifest.json':JSON.stringify(p.manifest,null,2)+'\n','expected.json':JSON.stringify(p.expected,null,2)+'\n','baseline.json':JSON.stringify(baseline,null,2)+'\n'}))writeFileSync(dir+'/'+name,value,{flag:'wx',mode:0o600});
 for(const label of ['A','B','C'])writeFileSync(dir+'/expected-'+label+'.json',JSON.stringify(personalExpectation(p,label),null,2)+'\n',{flag:'wx',mode:0o600});
 return{status:'PREPARED_NOT_APPLIED',files:8,originalRows:1072,addedRows:80,fullA17Pass:false};
}
export const CATALOG_SHA256='200309f0faadb9574713a6752389bc65dd45a144f36dfa8b07c7ea1bc536405b';
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===6);const [input,baseline,commit,out]=process.argv.slice(2);console.log(JSON.stringify(writePersonalHostedPacket(JSON.parse(readFileSync(input,'utf8')),JSON.parse(readFileSync(baseline,'utf8')),commit,out)));}
 catch{console.error('a17_v3_packet_blocked');process.exitCode=1;}
}
