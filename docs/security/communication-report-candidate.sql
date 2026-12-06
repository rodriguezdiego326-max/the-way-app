-- Build 216 phases 3-5 candidate; isolated testing only. Apply after audit names.
begin;

-- Review records are evidence classifications declared by the owner, not
-- verified provider outcomes. No raw provider payloads, message bodies,
-- addresses, tokens or notes. Never release an unresolved delivery guard here.
create table private.communication_reconciliation_reviews (
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 draft_id uuid not null,
 channel text not null check(channel in ('email','push')),
 source_kind text not null check(source_kind in ('external','branded')),
 source_id uuid not null,
 observed_status text not null check(observed_status in ('reserved','attempting','unknown')),
 disposition text not null check(disposition in ('investigating','acceptance_evidence','no_send_evidence','inconclusive')),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(source_kind,source_id,observed_status,disposition),
 check(source_kind<>'branded' or channel='email')
);
alter table private.communication_reconciliation_reviews enable row level security;
revoke all on private.communication_reconciliation_reviews from public,anon,authenticated,service_role;
revoke all on sequence private.communication_reconciliation_reviews_id_seq from public,anon,authenticated,service_role;
create index communication_reconciliation_actor_idx on private.communication_reconciliation_reviews(actor_id,id desc);
create index communication_reconciliation_source_idx on private.communication_reconciliation_reviews(source_kind,source_id,id desc);
create trigger communication_reconciliation_immutable before update or delete or truncate on private.communication_reconciliation_reviews
 for each statement execute function private.communication_reject_audit_mutation();

-- Reporting is restricted to verified live App Owner sessions. Fixed time
-- window, aggregate-only, no user enumeration. Snapshot is point-in-time.
create function public.communication_admin_report()
returns jsonb language plpgsql stable security definer set search_path='' as $report$
declare u uuid:=auth.uid(); cutoff timestamptz:=now()-interval '30 days'; review_cutoff timestamptz:=now()-interval '365 days'; ctl private.communication_global_control%rowtype; eligibility jsonb;
begin
 perform private.communication_live_owner_session();
 select * into ctl from private.communication_global_control where singleton;
 if not found then raise exception 'global_control_unavailable';end if;
 eligibility:=public.communication_eligibility_preview('all');
 return jsonb_build_object(
  'scope','app_owner','as_of',now(),'window_days',30,'window_from',cutoff,
  'production_email_enabled',false,'production_push_enabled',false,'paused',ctl.paused,
  'active_drafts',(select count(*) from private.communication_drafts where not archived),
  'current_plans',(select count(*) from private.communication_campaign_plans p join private.communication_drafts d on d.id=p.draft_id and d.revision=p.revision where p.cancelled_at is null and not d.archived),
  'publications_30d',(select count(*) from private.communication_in_app_publications where published_at>=cutoff),
  'withdrawals_30d',(select count(*) from private.communication_in_app_publications where withdrawn_at>=cutoff),
  'rehearsals_30d',(select count(*) from private.communication_push_rehearsals where checked_at>=cutoff),
  'audit_events_30d',(select count(*) from private.communication_audit_events where recorded_at>=cutoff),
  'owner_unresolved',(select count(*) from private.communication_owner_test_guard where owner_id=u),
  'owner_reviews_30d',(select count(*) from private.communication_reconciliation_reviews where actor_id=u and recorded_at>=cutoff),
  'eligible_accounts',jsonb_build_object('completed',eligibility->'completed_profiles','in_app',eligibility->'in_app','email',eligibility->'email','push',eligibility->'push'),
  'retention_review_days',365,'automatic_purge_enabled',false,
  'audit_review_due',(select count(*) from private.communication_audit_events where recorded_at<review_cutoff),
  'reconciliation_review_due',(select count(*) from private.communication_reconciliation_reviews where recorded_at<review_cutoff)
 );
end
$report$;

-- Bounded owner-only unresolved queue. The same attempt can have a provider
-- outcome recorded while the queue is read; the write RPC rechecks it.
create function public.communication_reconciliation_queue()
returns jsonb language plpgsql stable security definer set search_path='' as $queue$
declare u uuid:=auth.uid();
begin
 perform private.communication_live_owner_session();
 return jsonb_build_object('scope','app_owner','production_delivery_enabled',false,
 'total',(select count(*) from private.communication_owner_test_guard where owner_id=u),
 'attempts',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at,t.source_id) from (
  select g.source_kind,g.source_id,g.draft_id,g.channel,g.created_at,
   case when g.source_kind='external' then e.status else b.status end as status,
   case when g.source_kind='external' then e.draft_revision else b.draft_revision end as revision,
   case when g.source_kind='external' then e.language else b.language end as language,
   (select jsonb_build_object('disposition',r.disposition,'observed_status',r.observed_status,'recorded_at',r.recorded_at)
    from private.communication_reconciliation_reviews r where r.source_kind=g.source_kind and r.source_id=g.source_id and r.actor_id=u order by r.id desc limit 1) as latest_review
  from private.communication_owner_test_guard g
  left join private.communication_external_tests e on g.source_kind='external' and e.id=g.source_id and e.owner_id=u
  left join private.communication_branded_owner_attempts b on g.source_kind='branded' and b.id=g.source_id and b.owner_id=u
  where g.owner_id=u order by g.created_at,g.source_id limit 50
 )t),'[]'::jsonb),
 'recent_reviews',coalesce((select jsonb_agg(to_jsonb(t) order by t.id::bigint desc) from (
  select id::text as id,source_kind,source_id,draft_id,channel,observed_status,disposition,recorded_at
  from private.communication_reconciliation_reviews where actor_id=u order by communication_reconciliation_reviews.id desc limit 20
 )t),'[]'::jsonb));
end
$queue$;

-- No delivery authorization is created. Lock source row first, guard second,
-- matching the existing result-write lock order. Stale or resolved attempts
-- cannot be reviewed as currently unresolved. Duplicate review is idempotent.
create function public.communication_reconciliation_record(p_source_kind text,p_source_id uuid,p_expected_status text,p_disposition text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $review$
declare u uuid:=auth.uid(); d uuid; ch text; current_status text; review_id bigint; created boolean;
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true or p_source_kind is null or p_source_kind not in ('external','branded') or p_source_id is null
 or p_expected_status is null or p_expected_status not in ('reserved','attempting','unknown')
 or p_disposition is null or p_disposition not in ('investigating','acceptance_evidence','no_send_evidence','inconclusive')
 then raise exception 'invalid_reconciliation_review' using errcode='22023';end if;
 if p_source_kind='external' then
  select draft_id,channel,status into d,ch,current_status from private.communication_external_tests where id=p_source_id and owner_id=u for share;
 else
  select draft_id,'email',status into d,ch,current_status from private.communication_branded_owner_attempts where id=p_source_id and owner_id=u for share;
 end if;
 if not found or current_status is distinct from p_expected_status then raise exception 'refresh_unresolved_attempt_required' using errcode='22023';end if;
 perform 1 from private.communication_owner_test_guard where owner_id=u and draft_id=d and channel=ch and source_kind=p_source_kind and source_id=p_source_id for share;
 if not found then raise exception 'refresh_unresolved_attempt_required' using errcode='22023';end if;
 insert into private.communication_reconciliation_reviews(actor_id,draft_id,channel,source_kind,source_id,observed_status,disposition)
 values(u,d,ch,p_source_kind,p_source_id,current_status,p_disposition)
 on conflict(source_kind,source_id,observed_status,disposition) do nothing returning id into review_id;
 created:=found;
 if not created then select id into strict review_id from private.communication_reconciliation_reviews where source_kind=p_source_kind and source_id=p_source_id and observed_status=current_status and disposition=p_disposition and actor_id=u;end if;
 return jsonb_build_object('id',review_id::text,'created',created,'guard_retained',true,'production_delivery_enabled',false);
end
$review$;

revoke all on function public.communication_admin_report(),public.communication_reconciliation_queue(),public.communication_reconciliation_record(text,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.communication_admin_report(),public.communication_reconciliation_queue(),public.communication_reconciliation_record(text,uuid,text,text,boolean) to authenticated;
commit;
