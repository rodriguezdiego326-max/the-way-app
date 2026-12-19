-- Operator read only, after the paired account closure candidate is installed.
-- An expired or absent lease is not authorization to remove the account.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with totals as (
 select count(*) as pending,
  count(*) filter(where l.expires_at>statement_timestamp()) as active_attempt,
  count(*) filter(where l.expires_at<=statement_timestamp()) as expired_attempt,
  count(*) filter(where l.account_id is null) as no_attempt,
  count(*) filter(where p.id is not null or u.id is null) as inconsistent
 from account_closure.pending_auth m
 left join account_closure.in_flight l on l.account_id=m.account_id
 left join public.profiles p on p.id=m.account_id
 left join auth.users u on u.id=m.account_id
)
select to_jsonb(totals)||jsonb_build_object('state',case
 when inconsistent>0 then 'CHECK_DATA'
 when expired_attempt+no_attempt>0 then 'REVIEW'
 when active_attempt>0 then 'IN_PROGRESS'
 else 'QUIET' end) as removal_summary
from totals;
rollback;
