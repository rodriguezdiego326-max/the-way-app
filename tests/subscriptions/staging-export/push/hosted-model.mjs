import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {LABELS,EMAILS,read,hash,requireThat,exact} from '../hosted/model.mjs';
import {installedRecord} from '../hosted/execution-context.mjs';
import {installedBaseline} from '../personal/execution-context.mjs';
import {buildPersonalFixture,literal,quote,actorGuard} from '../personal/hosted-model.mjs';
import {matchPersonalExport} from '../../../../scripts/check-staging-personal-export-file.mjs';
export {literal,quote,actorGuard};
export const FIXTURE='a17-push-existing-users-v4';
export const STAMP='2026-12-12T19:00:00+00:00';
export const CATALOG=JSON.parse(read('tests/subscriptions/evidence/A17-COVERAGE-CATALOG-2026-12-12.json')).tables;
export const RELATIONS=CATALOG.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table);
export const contract=JSON.parse(read('tests/subscriptions/staging-export/push/projection-contract.json'));
export function inputDigest(input){return hash(JSON.stringify({projectRef:input.projectRef,actorIds:Object.fromEntries(LABELS.map(a=>[a,input.actorIds[a]])),nonce:input.nonce}));}
export function fingerprintsQuery(){return RELATIONS.map(n=>`SELECT '${n}'::text relation,count(*)::int rows,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),''),'UTF8')),'hex') sha256 FROM ${n} t`).join('\nUNION ALL\n');}
export function preserveGuard(baseline){
 requireThat(exact(baseline,['capturedAtUtc','fingerprints'])&&Array.isArray(baseline.fingerprints));
 requireThat(isDeepStrictEqual(baseline.fingerprints.map(r=>r.relation).sort(),[...RELATIONS].sort()));
 for(const r of baseline.fingerprints)requireThat(exact(r,['relation','rows','sha256'])&&Number.isSafeInteger(r.rows)&&r.rows>=0&&/^[a-f0-9]{64}$/.test(r.sha256));
 return `IF (SELECT jsonb_agg(to_jsonb(r) ORDER BY relation) FROM (${fingerprintsQuery()}) r) IS DISTINCT FROM ${literal([...baseline.fingerprints].sort((a,b)=>a.relation.localeCompare(b.relation)))} THEN RAISE EXCEPTION 'a17_push_previous_data_changed'; END IF;`;
}
const uuid=(nonce,kind,label,i)=>{const h=createHash('md5').update(`${FIXTURE}:${nonce}:${kind}:${label}:${i}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
const time=i=>new Date(Date.parse(STAMP)+i*1000).toISOString().replace('.000Z','+00:00');
export function buildPushFixture(input,{personalBaseline=installedBaseline(),record=installedRecord()}={}){
 const expected=buildPersonalFixture(input,personalBaseline,{record}).expected;
 for(const [index,label] of LABELS.entries()){
  const devices=[],deliveries=[];
  for(let i=1;i<=(label==='A'?1005:1);i++){
   devices.push({id:uuid(input.nonce,'device',label,i),platform:'ios',environment:'sandbox',enabled:false,app_build:296+index,created_at:time(i),updated_at:time(i),last_registered_at:time(i),invalidated_at:i%2===0?time(i):null});
   deliveries.push({id:uuid(input.nonce,'delivery',label,i),status:['sent','suppressed','failed'][index],attempt_count:i,last_attempt_at:time(i),created_at:time(i),updated_at:time(i)});
  }
  for(const [table,rows] of [['push_devices',devices],['push_deliveries',deliveries]])expected[label][table]=rows.sort((a,b)=>a.id.localeCompare(b.id)).map(row=>Object.fromEntries(Object.keys(contract.categories[table]).map(k=>[k,row[k]])));
 }
 return expected;
}
export function desiredSql(input){
 requireThat(/^[a-f0-9]{32}$/.test(input.nonce));
 const uid=(kind,label,index)=>`md5('${FIXTURE}:${input.nonce}:${kind}:'||${label}||':'||${index})::uuid`;
 return `WITH actors AS (SELECT v.*,u.id profile_id FROM (VALUES ('A','${EMAILS.A}',1005,296,'sent'),('B','${EMAILS.B}',1,297,'suppressed'),('C','${EMAILS.C}',1,298,'failed')) v(label,email,n,app_build,status) JOIN auth.users u ON u.email=v.email),
 base AS (SELECT a.*,g.i,'${STAMP}'::timestamptz+g.i*interval '1 second' stamp FROM actors a CROSS JOIN LATERAL generate_series(1,a.n) g(i)),
 wanted_devices AS (SELECT ${uid('device','label','i')} id,profile_id,${uid('installation','label','i')} installation_id,'ios'::text platform,
 encode(sha256(convert_to('SYNTHETIC_ONLY:${input.nonce}:'||label||':'||i,'UTF8')),'hex') token,'sandbox'::text environment,false enabled,app_build,
 stamp created_at,stamp updated_at,stamp last_registered_at,CASE WHEN i%2=0 THEN stamp ELSE NULL END invalidated_at,'SYNTHETIC_PUSH_INTERNAL_'||label last_error_code FROM base),
 wanted_deliveries AS (
 SELECT ${uid('delivery','b.label','b.i')} id,n.id activity_notification_id,${uid('device','b.label','b.i')} push_device_id,b.status,b.i attempt_count,
 ${uid('apns','b.label','b.i')} apns_id,'SYNTHETIC_PUSH_INTERNAL_'||b.label last_error_code,b.stamp last_attempt_at,b.stamp created_at,b.stamp updated_at
 FROM base b JOIN public.activity_notifications n ON n.recipient_profile_id=b.profile_id
 UNION ALL
 SELECT ${uid('cross','a.label','1')},n.id,${uid('device',"CASE a.label WHEN 'A' THEN 'B' ELSE 'A' END",'1')},'invalid_token',99999,
 ${uid('cross-apns','a.label','1')},'SYNTHETIC_CROSSED_OWNER','${STAMP}'::timestamptz,'${STAMP}'::timestamptz,'${STAMP}'::timestamptz
 FROM actors a JOIN public.activity_notifications n ON n.recipient_profile_id=a.profile_id WHERE a.label IN ('A','B'))`;
}
export function matchPushExport(value,wanted,now=Date.now()){
 requireThat(exact(value,['exported_at','export_manifest',...Object.keys(wanted)])&&Object.keys(wanted).length===50,'expected_records_mismatch');
 const counts=Object.fromEntries(Object.entries(wanted).map(([k,v])=>[k,v.length]));
 requireThat(isDeepStrictEqual(value.export_manifest,{schema_version:4,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:counts,household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:contract.scope}),'expected_records_mismatch');
 for(const t of Object.keys(contract.categories))requireThat(isDeepStrictEqual(value[t],wanted[t]),'expected_records_mismatch');
 const old={...value,export_manifest:{...value.export_manifest,schema_version:3,table_counts:{...counts}}},oldWanted={...wanted};delete old.export_manifest.push_scope;
 for(const t of Object.keys(contract.categories)){delete old[t];delete oldWanted[t];delete old.export_manifest.table_counts[t];}
 return matchPersonalExport(old,oldWanted,now)+counts.push_devices+counts.push_deliveries;
}
