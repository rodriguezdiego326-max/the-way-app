// Inject a fictional work item into query results only. Run separately
// from the actual watch. No notifications, claims or row changes.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

const parts=sqlStatements(readFileSync(new URL('staging-subscription-alert.sql',import.meta.url),'utf8')).map(s=>s.text);
assert.equal(parts.length,3);
assert.equal(parts[0],'begin read only;');
assert.equal(parts[2],'rollback;');
const original=parts[1].replace(/;$/,'');
assert.match(original,/^with clock as/i);
assert.doesNotMatch(original,/\b(?:insert|alter|drop|create|update|delete|call|execute|notify|truncate)\b/i);
const marker='from billing_candidate.refresh_jobs';
assert.equal(original.split(marker).length,5);
const steps=[
 ['live_before',null,''],
 ['lease_expired','leased','REFRESH_LEASE_EXPIRED'],
 ['retry_ready','queued','REFRESH_JOBS_READY'],
 ['retry_leased','leased',''],
 ['exhausted','review','REFRESH_REVIEW_ADDED'],
 ['notification_due',null,'NOTIFICATION_JOBS_READY','queued'],
 ['notification_expired',null,'NOTIFICATION_LEASE_EXPIRED','leased'],
 ['notification_claimed',null,'','leased'],
 ['notification_review',null,'NOTIFICATION_REVIEW_ADDED','queued'],
 ['notification_finished',null,'','completed'],
 ['sandbox_separate',null,'','queued'],
 ['recovered',null,'']
];
const cases=steps.map(([name,state,code,notification],i)=>{
 const lease=name==='lease_expired'?"interval '-1 minute'":"interval '1 minute'";
 // Include only the four fields used in the live classifier. Keep all
 // real rows so another alert prevents a false green rehearsal.
 const input=state?`(select state::text,available_at,lease_until,attempts from billing_candidate.refresh_jobs
  union all select '${state}',statement_timestamp()-interval '1 minute',statement_timestamp()+${lease},3) as drill_jobs`:null;
 let body=input?original.replaceAll(marker,'from '+input):original;
 if(notification){
  const token="'00000000-0000-4000-8000-000000000363'::uuid";
  const due=name==='notification_expired'?"interval '-1 minute'":"interval '1 minute'";
  const environment=name==='sandbox_separate'?'Sandbox':'Production';
  const source="from billing_candidate.notification_inbox i";
  assert.equal(original.split(source).length,3);
  body=body.replaceAll(source,`from (select environment,kind,state,notification_id,available_at,lease_until
    from billing_candidate.notification_inbox union all select '${environment}','reconcile','${notification}',${token},
    statement_timestamp()-interval '1 minute',statement_timestamp()+${due}) i`);
  if(name==='notification_review'){
   const review='from billing_candidate.notification_review';
   // Use a CTE to preserve both the unaliased and aliased consumers.
   body=body.replaceAll(review,'from drill_review').replace(/^with clock as/i,
    `with drill_review as (select notification_id,recorded_at,reason from billing_candidate.notification_review
      union all select ${token},statement_timestamp(),'review'),clock as`);
  }
 }
 return `select ${i} as step,'${name}' as scenario,'${code}' as expected,staging_subscription_alert as result from (\n${body}\n) r`;
});
export const rehearsal=`begin read only;
set local search_path=pg_catalog;
with cases as (
${cases.join('\nunion all\n')}
)
select scenario,result->>'state' as state,result->'issue_codes' as codes,
  (result->>'staging_status'='MATCHED' and result->'queue_counts'->>'billing_enabled'='false'
   and result->>'state'=case when expected='' then 'QUIET' else 'ALERT' end
   and result->'issue_codes'=case when expected='' then '[]'::jsonb else jsonb_build_array(expected) end)
  is true as passed
from cases order by step;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(rehearsal);
