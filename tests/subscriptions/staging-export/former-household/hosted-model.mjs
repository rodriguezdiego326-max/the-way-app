// Independent expired synthetic history; never creates users, sessions or grants.
import {isDeepStrictEqual} from 'node:util';
import {LABELS,EMAILS,hash,exact,requireThat} from '../hosted/model.mjs';
import {buildCommunityFixture,matchCommunityExport} from '../community/hosted-model.mjs';
import {quote} from '../personal/hosted-model.mjs';
export const FIXTURE='a17-former-household-own-actions-v7',CATEGORY='former_household_invitation_history';
export const ISSUED='2026-01-03T00:00:00+00:00',ACCEPTED='2026-01-03T00:01:00+00:00',EXPIRED='2026-01-04T00:00:00+00:00';
// key, household owner, issuer, acceptor, number of rows.
export const CASES=[
 ['AC','B','A','C',1],['CA','B','C','A',1],['AA','B','A','A',1],['CC','B','C','C',1],
 ['A_NULL','B','A',null,1],['NULL_A','B',null,'A',1],['C_NULL','B','C',null,1],['NULL_C','B',null,'C',1],
 ['NULL_NULL','B',null,null,1],['BB','A','B','B',1],['B_NULL','A','B',null,1],['NULL_B','A',null,'B',1],
 ['MANY','B','A',null,1005],
];
export function buildFormerHouseholdFixture(input,baseline,options={}){
 const old=buildCommunityFixture(input,baseline,options),expected=structuredClone(old.expected),raw=[];
 const family=a=>old.expected[a].community_family_memberships[0].family_reference;
 for(const [key,f,issuer,acceptor,n] of CASES)for(let i=0;i<n;i++){
  const h=hash(FIXTURE+':'+input.nonce+':'+key+':'+i);
  raw.push({id:`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`,
   family_profile_id:family(f),created_by_profile_id:issuer?input.actorIds[issuer]:null,
   accepted_by_profile_id:acceptor?input.actorIds[acceptor]:null,
   invite_code:hash(FIXTURE+':expired-code:'+input.nonce+':'+key+':'+i).slice(0,32),
   created_at:ISSUED,accepted_at:acceptor?ACCEPTED:null,expires_at:EXPIRED,revoked_at:EXPIRED});
 }
 raw.sort((a,b)=>a.id.localeCompare(b.id));
 const all=[...old.raw['public.family_invitations'],...raw].sort((a,b)=>a.id.localeCompare(b.id));
 for(const a of LABELS){
  const actor=input.actorIds[a];
  // These added rows never enter any v6 current-household invitation category.
  requireThat(raw.every(r=>r.family_profile_id!==family(a)||(r.created_by_profile_id!==actor&&r.accepted_by_profile_id!==actor)));
  expected[a][CATEGORY]=all.filter(r=>r.family_profile_id!==family(a)&&(r.created_by_profile_id===actor||r.accepted_by_profile_id===actor))
   .map(r=>({participant_role:r.created_by_profile_id===actor?(r.accepted_by_profile_id===actor?'both':'issuer'):'acceptor',
    issued_at:r.created_by_profile_id===actor?r.created_at:null,accepted_at:r.accepted_by_profile_id===actor?r.accepted_at:null}));
 }
 requireThat(isDeepStrictEqual(LABELS.map(a=>expected[a][CATEGORY].length),[1011,3,5]));
 return {raw,expected,priorExpected:old.expected,nonce:input.nonce};
}
export function desiredExpression(fixture){
 requireThat(/^[a-f0-9]{32}$/.test(fixture.nonce));
 const actor=column=>`(SELECT id FROM auth.users WHERE email=CASE ${column} ${LABELS.map(a=>`WHEN '${a}' THEN '${EMAILS[a]}'`).join(' ')} END)`;
 return `SELECT r.* FROM (WITH descriptors(key,owner,issuer,acceptor,n) AS (VALUES
 ${CASES.map(row=>'('+row.map(x=>x===null?'NULL':typeof x==='number'?x:quote(x)).join(',')+')').join(',')}),
 generated AS (SELECT d.*,i,encode(sha256(convert_to('${FIXTURE}:${fixture.nonce}:'||key||':'||i,'UTF8')),'hex') h,
 encode(sha256(convert_to('${FIXTURE}:expired-code:${fixture.nonce}:'||key||':'||i,'UTF8')),'hex') code
 FROM descriptors d CROSS JOIN LATERAL generate_series(0,d.n-1) i)
 SELECT jsonb_build_object('id',substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12),
 'family_profile_id',(SELECT family_profile_id FROM public.family_account_memberships WHERE profile_id=${actor('owner')}),
 'created_by_profile_id',${actor('issuer')},'accepted_by_profile_id',${actor('acceptor')},
 'invite_code',substr(code,1,32),'created_at','${ISSUED}','accepted_at',CASE WHEN acceptor IS NOT NULL THEN '${ACCEPTED}' END,
 'expires_at','${EXPIRED}','revoked_at','${EXPIRED}') value FROM generated) j
 CROSS JOIN LATERAL jsonb_populate_record(NULL::public.family_invitations,j.value) r`;
}
export function matchFormerHouseholdExport(value,wanted,now=Date.now()){
 requireThat(exact(value,['exported_at','export_manifest',...Object.keys(wanted)])&&Object.keys(wanted).length===69,'expected_records_mismatch');
 const counts=Object.fromEntries(Object.entries(wanted).map(([k,v])=>[k,v.length]));
 requireThat(value.export_manifest?.schema_version===7&&value.export_manifest.former_household_scope==='requester_own_invitation_actions_outside_current_household_v1'&&
 isDeepStrictEqual(value.export_manifest.table_counts,counts)&&isDeepStrictEqual(value[CATEGORY],wanted[CATEGORY]),'expected_records_mismatch');
 const prior={...value,export_manifest:{...value.export_manifest,schema_version:6,table_counts:{...counts}}},priorWanted={...wanted};
 delete prior.export_manifest.former_household_scope;delete prior.export_manifest.table_counts[CATEGORY];delete prior[CATEGORY];delete priorWanted[CATEGORY];
 return matchCommunityExport(prior,priorWanted,now)+wanted[CATEGORY].length;
}
