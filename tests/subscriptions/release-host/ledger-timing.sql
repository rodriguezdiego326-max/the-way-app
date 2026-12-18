-- Only reads constructed records. No receipts, users, jobs or switches are modified.
begin read only;
with examples(label,age_minutes,remaining_minutes,status,eligible,env,expected,refresh_minutes) as (values
 ('fresh paid',1,60,1,true,'Production','fresh',4),
 ('due paid',7,60,1,true,'Production','refresh_due',-2),
 ('stale paid',16,60,1,true,'Production','stale_snapshot',-11),
 ('expires early',1,1,1,true,'Production','fresh',1),
 ('expired',4,-1,1,true,'Production','expired',-1),
 ('future clock',-2,60,1,true,'Production','invalid_clock',7),
 ('no grace proof',1,-5,4,false,'Production','verified_denial',4),
 ('billing retry',1,-5,3,false,'Production','verified_denial',14),
 ('revoked',1,60,5,false,'Production','verified_denial',1439),
 ('Sandbox excluded',1,60,1,true,'Sandbox','verified_denial',4)
), projected as (
 select label,expected,refresh_minutes,
  row(null::text,null::uuid,null::text,statement_timestamp()-make_interval(mins=>age_minutes),
   statement_timestamp()-make_interval(mins=>age_minutes),'com.rfgforge.solapath.family.monthly',
   status,statement_timestamp()+make_interval(mins=>remaining_minutes),eligible,env)::billing_candidate.observations as sample
 from examples
)
select label, billing_candidate.snapshot_state(sample)=expected as state_ok,
 billing_candidate.refresh_due_at(sample)=statement_timestamp()+make_interval(mins=>refresh_minutes) as schedule_ok
from projected order by label;
rollback;
