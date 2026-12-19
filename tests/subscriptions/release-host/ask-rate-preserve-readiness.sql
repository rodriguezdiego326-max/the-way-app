-- Summarize compatibility with ask-rate-preserve.sql. Deliberately separate
-- from the strict, all-UUID check for an empty Staging installation.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with rows as (
 select r.identifier, r.endpoint, p.id as owner_id, r.tokens, r.last_refill_at,
   count(*) over (partition by r.identifier, r.endpoint) as copies
 from public.rate_limit_buckets r
 left join public.profiles p on p.id::text=r.identifier
), classified as (
 select case
   when endpoint is distinct from 'intelligence' or copies<>1
      or tokens is null or tokens not between 0 and 20
      or last_refill_at is null or not isfinite(last_refill_at) then 'review'
   when owner_id is not null then 'owned'
   when identifier='anonymous' and last_refill_at<statement_timestamp()-interval '30 days' then 'preserve'
   else 'review' end as disposition
 from rows
)
select count(*)::int as total,count(*) filter(where disposition='owned')::int as linked,
 count(*) filter(where disposition='preserve')::int as preserve_unlinked,
 count(*) filter(where disposition='review')::int as review_required,
 count(*) filter(where disposition='review')=0 as compatible_data_only
from classified;
rollback;
