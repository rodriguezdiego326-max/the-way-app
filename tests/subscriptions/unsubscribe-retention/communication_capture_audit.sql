CREATE OR REPLACE FUNCTION private.communication_capture_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 d uuid; rev integer; ch text; event_name text; result_name text:='recorded';
 source uuid; owner_ref uuid; plan_ref uuid; actor uuid:=auth.uid();
begin
 if tg_table_schema <> 'private' then raise exception 'invalid_audit_source';end if;
 case tg_table_name
 when 'communication_drafts' then
  d:=new.id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.created_by;
  if tg_op='INSERT' then event_name:='draft_created';
  elsif new.archived and not old.archived then event_name:='draft_archived';
  elsif new.revision is distinct from old.revision then event_name:='draft_revised';
  else return new;end if;
 when 'communication_campaign_plans' then
  d:=new.draft_id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='plan_prepared';
  elsif old.cancelled_at is null and new.cancelled_at is not null then event_name:='plan_cancelled';
  else return new;end if;
 when 'communication_campaign_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  d:=new.draft_id; rev:=new.revision; source:=new.id; owner_ref:=new.owner_id;
  select channel into strict ch from private.communication_drafts where id=d;
  event_name:='plan_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='publication_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_control' then
  if new.armed_preview is null or new.armed_preview is not distinct from old.armed_preview then return new;end if;
  source:=new.armed_preview;owner_ref:=new.armed_owner;
  select plan_id into strict plan_ref from private.communication_in_app_publication_previews where id=source;
  event_name:='publication_armed';result_name:='no_send';
 when 'communication_in_app_publications' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='publication_published';result_name:='published';
  elsif old.withdrawn_at is null and new.withdrawn_at is not null then event_name:='publication_withdrawn';result_name:='withdrawn';
  else return new;end if;
 when 'communication_push_reviews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_reviewed';result_name:='no_send';
 when 'communication_push_rehearsals' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_rehearsed';result_name:='no_send';
 when 'communication_external_tests' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:=new.channel;source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_external_test_status';result_name:=new.status;
 when 'communication_branded_owner_attempts' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:='email';source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_branded_email_status';result_name:=new.status;
 else raise exception 'invalid_audit_source';
 end case;
 if plan_ref is not null then
  select draft_id,revision,channel into strict d,rev,ch
  from private.communication_campaign_plans where id=plan_ref;
 end if;
 insert into private.communication_audit_events
 (actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
 values(actor,case when actor is null then 'backend_context' else 'authenticated_context' end,
 owner_ref,d,rev,ch,event_name,result_name,source);
 return new;
end;
$function$
