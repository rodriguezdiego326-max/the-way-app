// Deterministic expired/inactive staging records; no Auth, network or grants.
import {isDeepStrictEqual} from 'node:util';
import {LABELS,EMAILS,read,hash,exact,requireThat,buildFixture} from '../hosted/model.mjs';
import {buildBillingFixture,matchBillingExport,RELATIONS,fingerprintsQuery} from '../billing/hosted-model.mjs';
import {quote,literal,actorGuard} from '../personal/hosted-model.mjs';
export {RELATIONS,fingerprintsQuery,actorGuard};
export const FIXTURE='a17-community-inactive-history-v6',STAMP='2026-01-01T00:00:00+00:00',EXPIRED='2026-01-02T00:00:00+00:00';
export const TABLES=['private.app_admins','public.circles','public.family_invitations'];
export const CONTRACT=JSON.parse(read('tests/subscriptions/staging-export/community/projection-contract.json')).categories;
export function baselineGuard(baseline,{seeded=false}={}){
 requireThat(exact(baseline,['capturedAtUtc','fingerprints','legacy','catalogMatched','catalogObservedAtUtc','catalogSourceSha256'])&&baseline.catalogMatched===true&&baseline.catalogSourceSha256==='bc5de9877e47042cf9e5a531ab38214de6f67142364cd94c87328aef3060cd60');
 requireThat(isDeepStrictEqual(baseline.fingerprints.map(x=>x.relation).sort(),[...RELATIONS].sort()));
 for(const r of baseline.fingerprints)requireThat(exact(r,['relation','rows','sha256'])&&Number.isSafeInteger(r.rows)&&r.rows>=0&&/^[a-f0-9]{64}$/.test(r.sha256)&&(!TABLES.includes(r.relation)||r.rows===0));
 const relations=RELATIONS.filter(t=>!seeded||!TABLES.includes(t));
 const wanted=baseline.fingerprints.filter(r=>relations.includes(r.relation)).sort((a,b)=>a.relation.localeCompare(b.relation));
 return `IF (SELECT jsonb_agg(to_jsonb(r) ORDER BY relation) FROM (${fingerprintsQuery(relations)}) r) IS DISTINCT FROM ${literal(wanted)} THEN RAISE EXCEPTION 'a17_community_previous_rows_changed'; END IF;`;
}
export function buildCommunityFixture(input,baseline,options={}){
 baselineGuard(baseline);const old=buildFixture(input),billing=buildBillingFixture(input,options),expected=structuredClone(billing.expected);
 const uid=(kind,a,i=0)=>{const h=hash(FIXTURE+':'+input.nonce+':'+kind+':'+a+':'+i);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
 const family=a=>old.recordId('family_profiles',a==='C'?'A':a);
 const raw=Object.fromEntries(TABLES.map(t=>[t,[]]));
 requireThat(exact(baseline.legacy,LABELS));
 for(const a of LABELS){
  for(const k of Object.keys(CONTRACT))expected[a][k]=[];
  const l=baseline.legacy[a];requireThat(exact(l,['church','sermon'])&&exact(l.church,Object.keys(CONTRACT.community_church_profiles))&&exact(l.sermon,Object.keys(CONTRACT.community_sermons)));
  requireThat(l.church.name==='A17_HOSTED_'+a&&l.church.source==='user_created'&&l.church.city===null&&l.church.website===null&&l.sermon.date==='2026-12-11T12:00:00+00:00'&&l.sermon.passage==='Psalm 23'&&['speaker','title','series'].every(k=>l.sermon[k]===null));
  for(const r of [l.church,l.sermon])requireThat(typeof r.created_at==='string'&&Number.isFinite(Date.parse(r.created_at)));
  expected[a].community_church_profiles=[structuredClone(l.church)];expected[a].community_sermons=[structuredClone(l.sermon)];
  expected[a].community_family_memberships=[{family_reference:family(a),role:a==='C'?'ADULT':'OWNER',joined_at:'2026-12-11T12:00:00+00:00'}];
  if(a!=='C'){
   const role={role:'APP_ADMIN',active:false,created_at:STAMP,updated_at:STAMP};
   raw['private.app_admins'].push({profile_id:input.actorIds[a],...role});expected[a].community_app_roles.push(role);
  }
  const circles=[];
  for(let i=0;i<(a==='A'?1005:1);i++)circles.push({id:uid('circle',a,i),name:`A17_V6_${a}_${i}`,circle_type:'Other',description:i===0?'Synthetic owned circle '+a:null,owner_profile_id:input.actorIds[a],privacy:'PRIVATE',created_at:STAMP,updated_at:STAMP});
  circles.sort((a,b)=>a.id.localeCompare(b.id));raw['public.circles'].push(...circles);
  expected[a].community_circles=circles.map(r=>Object.fromEntries(Object.keys(CONTRACT.community_circles).map(k=>[k,r[k]])));
 }
 const invites=[['AC','A','A','C'],['CA','A','C','A'],['CC','A','C','C'],['B','B','B',null],['AB','B','A','B']];
 for(const [key,f,issuer,acceptor] of invites)raw['public.family_invitations'].push({id:uid('invite',key),family_profile_id:family(f),created_by_profile_id:input.actorIds[issuer],accepted_by_profile_id:acceptor?input.actorIds[acceptor]:null,invite_code:hash(FIXTURE+':expired-code:'+input.nonce+':'+key).slice(0,32),expires_at:EXPIRED,accepted_at:acceptor?STAMP:null,revoked_at:EXPIRED,created_at:STAMP});
 raw['public.family_invitations'].sort((a,b)=>a.id.localeCompare(b.id));
 for(const a of LABELS)expected[a].community_family_invitations=raw['public.family_invitations'].filter(r=>r.family_profile_id===family(a)&&(r.created_by_profile_id===input.actorIds[a]||r.accepted_by_profile_id===input.actorIds[a])).map(r=>({participant_role:r.created_by_profile_id===input.actorIds[a]?(r.accepted_by_profile_id===input.actorIds[a]?'both':'issuer'):'acceptor',expires_at:r.expires_at,accepted_at:r.accepted_at,revoked_at:r.revoked_at,created_at:r.created_at}));
 const bindings=Object.fromEntries(LABELS.map(a=>[input.actorIds[a],{token:'actor_'+a,sql:`SELECT id FROM auth.users WHERE email=${quote(EMAILS[a])}`} ]));
 for(const a of ['A','B'])bindings[family(a)]={token:'family_'+a,sql:`SELECT m.family_profile_id FROM public.family_account_memberships m JOIN auth.users u ON u.id=m.profile_id WHERE u.email=${quote(EMAILS[a])}`};
 return {raw,expected,bindings,nonce:input.nonce};
}
export function desiredExpression(table,fixture){
 requireThat(TABLES.includes(table));
 if(table==='public.circles'){
  requireThat(/^[a-f0-9]{32}$/.test(fixture.nonce));
  return `SELECT * FROM (WITH actors AS (SELECT a.*,u.id profile_id FROM (VALUES ('A','${EMAILS.A}',1005),('B','${EMAILS.B}',1),('C','${EMAILS.C}',1)) a(label,email,n) JOIN auth.users u USING(email)),
  generated AS (SELECT a.*,i,encode(sha256(convert_to('${FIXTURE}:${fixture.nonce}:circle:'||label||':'||i,'UTF8')),'hex') h FROM actors a CROSS JOIN LATERAL generate_series(0,a.n-1) i)
  SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid id,
  'A17_V6_'||label||'_'||i name,'Other'::text circle_type,CASE WHEN i=0 THEN 'Synthetic owned circle '||label END description,
  profile_id owner_profile_id,'PRIVATE'::text privacy,'${STAMP}'::timestamptz created_at,'${STAMP}'::timestamptz updated_at FROM generated) wanted_circles`;
 }
 let json=JSON.stringify(fixture.raw[table]);
 for(const [id,{token}] of Object.entries(fixture.bindings))json=json.replaceAll(JSON.stringify(id),JSON.stringify('@'+token));
 let expression=quote(json);
 for(const {token,sql} of Object.values(fixture.bindings))expression=`replace(${expression},${quote(JSON.stringify('@'+token))},coalesce(to_jsonb((${sql})::text)::text,'null'))`;
 return `SELECT * FROM jsonb_populate_recordset(NULL::${table},(${expression})::jsonb)`;
}
export function matchCommunityExport(value,wanted,now=Date.now()){
 requireThat(exact(value,['exported_at','export_manifest',...Object.keys(wanted)])&&Object.keys(wanted).length===68,'expected_records_mismatch');
 const counts=Object.fromEntries(Object.entries(wanted).map(([k,v])=>[k,v.length]));
 requireThat(isDeepStrictEqual(value.export_manifest,{schema_version:6,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:counts,household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:'requester_registration_and_delivery_v1',billing_scope:'requester_billing_history_v1',community_scope:'requester_and_current_household_history_v1'}),'expected_records_mismatch');
 const old={...value,export_manifest:{...value.export_manifest,schema_version:5,table_counts:{...counts}}},oldWanted={...wanted};delete old.export_manifest.community_scope;
 let n=0;for(const k of Object.keys(CONTRACT)){requireThat(isDeepStrictEqual(value[k],wanted[k]),'expected_records_mismatch');n+=counts[k];delete old[k];delete oldWanted[k];delete old.export_manifest.table_counts[k];}
 return matchBillingExport(old,oldWanted,now)+n;
}
