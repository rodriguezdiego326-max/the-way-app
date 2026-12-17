-- Staging V2 and authorized isolated restore only. Check provider identity first.
-- Run once against each database. Compare only counts and pass flags externally.
-- No credentials, account IDs, object names or individual receipts are returned.
begin read only;
set local timezone to 'UTC';

with account_set as (
  select count(*) as users_at_cutoff,
    encode(sha256(convert_to(jsonb_agg(jsonb_build_array(id,created_at)
         order by id)::text,'UTF8')),'hex') as fingerprint
  from auth.users where created_at <= '2026-12-17 06:08:50Z'
), inventory as (
  select
    (select count(*) from auth.users where created_at > '2026-12-17 06:08:50Z') as later_users,
    (select count(*) from storage.buckets) as buckets,
    (select count(*) from storage.buckets where public) as public_buckets,
    (select count(*) from storage.objects) as object_metadata,
    (select count(*) from vault.secrets) as vault_entries,
    (select count(*) from pg_subscription) as subscriptions,
    (select count(*) from pg_foreign_server) as foreign_servers,
    (select count(*) from pg_extension where extname in
      ('pg_net','pg_cron','http','pgmq','dblink','wrappers')) as outbound_extensions,
    (select count(*) from pg_trigger t join pg_proc f on f.oid=t.tgfoid
       where not t.tgisinternal and f.prosrc ~* 'http_request|http_post|http_get|net\.') as outbound_trigger_indicators
)
select a.users_at_cutoff, coalesce(a.users_at_cutoff=4 and
  a.fingerprint='4ffdad08a286d14cca316c2aad6bdc5e3af9b04b03d67ef6be7c66d54d46c40e',false) as account_set_matches,
  i.*
from account_set a cross join inventory i;

rollback;
