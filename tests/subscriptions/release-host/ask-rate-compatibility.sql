-- Read-only data compatibility check for the candidate Ask rate counter.
-- No identifiers, timestamps or questions leave the database. Never cast
-- arbitrary legacy text to uuid or silently discard an unknown owner.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with checked as (
 select r.endpoint is distinct from 'intelligence' as other_endpoint,
   p.id is null as unresolved_owner,
   r.tokens is null or r.tokens not between 0 and 20 or
     r.last_refill_at is null or not isfinite(r.last_refill_at) as invalid_state,
   count(*) over (partition by r.identifier,r.endpoint)>1 as duplicate_key
 from public.rate_limit_buckets r
 left join public.profiles p on p.id::text=r.identifier
)
select count(*)::int as total,
 count(*) filter(where other_endpoint)::int as other_endpoints,
 count(*) filter(where unresolved_owner)::int as unresolved_owners,
 count(*) filter(where invalid_state)::int as invalid_states,
 count(*) filter(where duplicate_key)::int as repeated_rows,
 count(*) filter(where not (other_endpoint or unresolved_owner or invalid_state or duplicate_key))::int as compatible_rows,
 count(*) filter(where other_endpoint or unresolved_owner or invalid_state or duplicate_key)=0 as all_rows_compatible
from checked;
rollback;
