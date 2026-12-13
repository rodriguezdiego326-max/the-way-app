// Deterministic synthetic billing history. No Auth, network, purchase or grant writes.
import {isDeepStrictEqual} from 'node:util';
import {LABELS,EMAILS,read,hash,exact,requireThat,buildFixture} from '../hosted/model.mjs';
import {buildPushFixture,matchPushExport} from '../push/hosted-model.mjs';
import {literal,quote,actorGuard} from '../personal/hosted-model.mjs';
export {literal,actorGuard};
export const FIXTURE='a17-billing-expired-history-v5';
export const STAMP='2026-01-01T00:00:00+00:00',EXPIRED='2026-01-02T00:00:00+00:00';
// Independent allow-list: do not derive expected output from the SQL projection.
export const CONTRACT={
 billing_adult_review_requests:['requested_at','state','reviewed_at'],
 billing_adult_review_audit:['action','recorded_at'],
 billing_adult_eligibility:['verified_at','expires_at'],
 billing_daily_usage:['day_utc','feature','used'],
 billing_family_seats:['participant_role','state','created_at','expires_at','accepted_at','revoked_at'],
 billing_purchase_lineages:['original_transaction_id'],
 billing_transaction_ownership:['original_transaction_id','transaction_id'],
 billing_observations:['original_transaction_id','transaction_id','observed_at','signed_at','product_id','apple_status','expires_at','eligible','environment'],
 billing_grace_evidence:['original_transaction_id','observed_at','renewal_signed_at','grace_expires_at','paid_renewal'],
 billing_notifications:['original_transaction_id','transaction_id','environment','notification_type','signed_at','received_at','state'],
 billing_notification_reviews:['original_transaction_id','transaction_id','reason','recorded_at'],
 billing_refresh_jobs:['original_transaction_id','state'],
};
export const TABLES=['adult_review_requests','adult_review_audit','family_adult_eligibility','daily_usage','family_seats','lineages','transaction_owners','observations','grace_evidence','notification_inbox','notification_review','refresh_jobs'];
export const CATALOG=JSON.parse(read('tests/subscriptions/evidence/A17-V4-COVERAGE-CATALOG-2026-12-12.json')).tables;
export const RELATIONS=CATALOG.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table);
export const PRESERVED=RELATIONS.filter(t=>!TABLES.some(n=>t==='billing_candidate.'+n));
export function fingerprintsQuery(relations=RELATIONS){
 requireThat(Array.isArray(relations)&&relations.every(r=>RELATIONS.includes(r))&&new Set(relations).size===relations.length);
 return relations.map(n=>`SELECT '${n}'::text relation,count(*)::int rows,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),''),'UTF8')),'hex') sha256 FROM ${n} t`).join('\nUNION ALL\n');
}
export function preserveGuard(baseline,{all=false}={}){
 requireThat(exact(baseline,['capturedAtUtc','fingerprints'])&&typeof baseline.capturedAtUtc==='string'&&Number.isFinite(Date.parse(baseline.capturedAtUtc)));
 requireThat(Array.isArray(baseline.fingerprints)&&isDeepStrictEqual(baseline.fingerprints.map(r=>r.relation).sort(),[...RELATIONS].sort()));
 for(const r of baseline.fingerprints)requireThat(exact(r,['relation','rows','sha256'])&&Number.isSafeInteger(r.rows)&&r.rows>=0&&/^[a-f0-9]{64}$/.test(r.sha256));
 requireThat(baseline.fingerprints.filter(r=>!PRESERVED.includes(r.relation)).every(r=>r.rows===0),'prerequisite_failed');
 const relations=all?RELATIONS:PRESERVED,rows=baseline.fingerprints.filter(r=>relations.includes(r.relation)).sort((a,b)=>a.relation.localeCompare(b.relation));
 return `IF (SELECT jsonb_agg(to_jsonb(r) ORDER BY relation) FROM (${fingerprintsQuery(relations)}) r) IS DISTINCT FROM ${literal(rows)} THEN RAISE EXCEPTION 'a17_billing_existing_data_changed'; END IF;`;
}
export function buildBillingFixture(input,options={}){
 const base=buildFixture(input),expected=buildPushFixture(input,options),raw=Object.fromEntries(TABLES.map(t=>[t,[]]));
 const uid=(kind,a)=>{const h=hash(FIXTURE+':'+input.nonce+':'+kind+':'+a);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
 const original=a=>'91'+BigInt('0x'+hash(input.nonce+':billing:'+a).slice(0,15)).toString().padStart(19,'0');
 const transaction=a=>'92'+BigInt('0x'+hash(input.nonce+':transaction:'+a).slice(0,15)).toString().padStart(19,'0');
 const member=a=>base.recordId('family_account_memberships',a),family=a=>base.recordId('family_profiles',a==='C'?'A':a);
 const pick=(name,row)=>Object.fromEntries(CONTRACT[name].map(k=>{requireThat(Object.hasOwn(row,k));return[k,row[k]];}));
 const add=(a,table,category,row)=>{raw[table].push(row);if(category)expected[a][category].push(pick(category,row));};
 for(const [index,a] of LABELS.entries()){
  for(const name of Object.keys(CONTRACT))expected[a][name]=[];
  const account_id=input.actorIds[a],membership_id=member(a),original_transaction_id=original(a),transaction_id=transaction(a);
  add(a,'adult_review_requests','billing_adult_review_requests',{membership_id,account_id,requested_at:STAMP,state:'declined',reviewed_at:STAMP,reviewer_id:input.actorIds.B});
  add(a,'adult_review_audit','billing_adult_review_audit',{event_id:uid('audit',a),membership_id,account_id,reviewer_id:input.actorIds.B,action:'declined',recorded_at:STAMP});
  add(a,'family_adult_eligibility','billing_adult_eligibility',{membership_id,account_id,verified_at:STAMP,expires_at:EXPIRED});
  for(let i=0;i<(a==='A'?1005:1);i++)add(a,'daily_usage','billing_daily_usage',{account_id,day_utc:new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10),feature:'ask',used:i+index+1});
  add(a,'lineages','billing_purchase_lineages',{original_transaction_id,account_id});
  add(a,'transaction_owners','billing_transaction_ownership',{transaction_id,original_transaction_id});
  add(a,'observations','billing_observations',{original_transaction_id,account_id,transaction_id,observed_at:STAMP,signed_at:STAMP,product_id:'com.rfgforge.solapath.plus.monthly',apple_status:2,expires_at:EXPIRED,eligible:false,environment:'Production'});
  add(a,'grace_evidence','billing_grace_evidence',{original_transaction_id,observed_at:STAMP,renewal_signed_at:STAMP,grace_expires_at:EXPIRED,paid_renewal:true});
  const notification={environment:'Production',notification_id:uid('notification',a),payload_hash:hash('SYNTHETIC_NOT_APPLE:'+input.nonce+':'+a),signed_at:STAMP,notification_type:'EXPIRED',kind:'reconcile',original_transaction_id,transaction_id,received_at:STAMP,state:'completed',available_at:STAMP,attempts:0,lease_token:null,lease_until:null};
  add(a,'notification_inbox','billing_notifications',notification);
  const review={notification_id:notification.notification_id,environment:'Production',reason:'review',recorded_at:STAMP};raw.notification_review.push(review);
  expected[a].billing_notification_reviews.push(pick('billing_notification_reviews',{...review,original_transaction_id,transaction_id}));
  add(a,'refresh_jobs','billing_refresh_jobs',{original_transaction_id,state:'review',available_at:STAMP,attempts:0,lease_token:null,lease_until:null});
 }
 const seat={invitation_id:uid('seat','AC'),family_id:family('A'),purchaser_id:input.actorIds.A,recipient_id:input.actorIds.C,purchaser_membership_id:member('A'),recipient_membership_id:member('C'),state:'revoked',created_at:STAMP,expires_at:EXPIRED,accepted_at:STAMP,revoked_at:EXPIRED};
 raw.family_seats.push(seat);
 for(const a of ['A','C'])expected[a].billing_family_seats.push(pick('billing_family_seats',{...seat,participant_role:a==='A'?'purchaser':'recipient'}));
 // Deliberately crossed and unbound service records must not leak to any actor.
 for(const [kind,own,other,environment] of [['cross-a','A','B','Production'],['cross-b','B','A','Production'],['sandbox','A','A','Sandbox'],['unbound','A','A','Production']]){
  const unbound=kind==='unbound',notification_id=kind==='sandbox'?uid('notification','A'):uid(kind,'x');
  raw.notification_inbox.push({...raw.notification_inbox[0],environment,notification_id,original_transaction_id:unbound?null:original(own),transaction_id:unbound?null:transaction(other),kind:unbound?'manual_review':'reconcile',state:unbound?'review':'completed',payload_hash:hash('SYNTHETIC_EXCLUDED:'+input.nonce+':'+kind)});
  if(environment==='Production')raw.notification_review.push({notification_id,environment,reason:unbound?'unbound':'review',recorded_at:STAMP});
 }
 const bindings=Object.fromEntries(LABELS.flatMap(a=>[[input.actorIds[a],{token:'actor_'+a,sql:`SELECT id FROM auth.users WHERE email=${quote(EMAILS[a])}`}],[member(a),{token:'member_'+a,sql:`SELECT m.id FROM public.family_account_memberships m JOIN auth.users u ON u.id=m.profile_id WHERE u.email=${quote(EMAILS[a])}`}]]));
 for(const a of ['A','B'])bindings[family(a)]={token:'family_'+a,sql:`SELECT m.family_profile_id FROM public.family_account_memberships m JOIN auth.users u ON u.id=m.profile_id WHERE u.email=${quote(EMAILS[a])}`};
 return {raw,expected,bindings};
}
export function desiredExpression(table,fixture){
 requireThat(TABLES.includes(table));let json=JSON.stringify(fixture.raw[table]);
 for(const [id,{token}] of Object.entries(fixture.bindings))json=json.replaceAll(JSON.stringify(id),JSON.stringify('@'+token));
 let expression=quote(json);
 for(const {token,sql} of Object.values(fixture.bindings))expression=`replace(${expression},${quote(JSON.stringify('@'+token))},coalesce(to_jsonb((${sql})::text)::text,'null'))`;
 return `SELECT * FROM jsonb_populate_recordset(NULL::billing_candidate.${table},(${expression})::jsonb)`;
}
export function matchBillingExport(value,wanted,now=Date.now()){
 requireThat(exact(value,['exported_at','export_manifest',...Object.keys(wanted)])&&Object.keys(wanted).length===62,'expected_records_mismatch');
 const counts=Object.fromEntries(Object.entries(wanted).map(([k,v])=>[k,v.length]));
 requireThat(isDeepStrictEqual(value.export_manifest,{schema_version:5,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:counts,household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:'requester_registration_and_delivery_v1',billing_scope:'requester_billing_history_v1'}),'expected_records_mismatch');
 const old={...value,export_manifest:{...value.export_manifest,schema_version:4,table_counts:{...counts}}},oldWanted={...wanted};delete old.export_manifest.billing_scope;
 let n=0;for(const name of Object.keys(CONTRACT)){requireThat(isDeepStrictEqual(value[name],wanted[name]),'expected_records_mismatch');n+=counts[name];delete old[name];delete oldWanted[name];delete old.export_manifest.table_counts[name];}
 return matchPushExport(old,oldWanted,now)+n;
}
