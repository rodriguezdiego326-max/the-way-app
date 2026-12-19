-- Internal Staging V2 pre/post comparison. Use alongside staging-reader-continuity.sql.
-- A single aggregate row. Keep the digests private, record only match or difference.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
select statement_timestamp() checked_at,
 (select count(*) from auth.users where raw_app_meta_data->>'solapath_fixture'='continuity-v1'
   and email like 'probe-continuity-%@example.invalid') remaining_probes,
 (select count(*) from auth.users) users,(select count(*) from auth.sessions) sessions,(select count(*) from public.profiles) profiles,
(select count(*) from public.ask_conversations) chats,(select count(*) from public.ask_messages) msgs,(select count(*) from public.memories) memories,
(select count(*) from public.family_profiles) homes,(select count(*) from public.family_account_memberships) memberships,(select count(*) from public.family_invitations) invites,
(select count(*) from billing_candidate.adult_review_requests) reviews,(select count(*) from billing_candidate.family_seats) seats, (select count(*) from billing_candidate.daily_usage) usage,
(select count(*) from billing_candidate.customer_sandbox_window) windows,billing_candidate.release_enabled() enabled,
 (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]'),'UTF8')),'hex') from public.ask_messages t) message_digest,
 (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]'),'UTF8')),'hex') from public.ask_conversations t) chat_digest,
 (select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]'),'UTF8')),'hex') from public.memories t) memory_digest;
rollback;