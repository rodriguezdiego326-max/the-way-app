CREATE OR REPLACE FUNCTION private.communication_owner_test_guard_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare mode_name text; channel_name text; acquired uuid;
begin
 if tg_table_schema<>'private' then raise exception 'invalid_guard_source';end if;
 if tg_table_name='communication_external_tests' then mode_name:='external';channel_name:=new.channel;
 elsif tg_table_name='communication_branded_owner_attempts' then mode_name:='branded';channel_name:='email';
 else raise exception 'invalid_guard_source';end if;
 if tg_op='INSERT' then
  if new.status<>'reserved' then raise exception 'reservation_required' using errcode='42501';end if;
  insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
   values(new.owner_id,new.draft_id,channel_name,mode_name,new.id)
   on conflict(owner_id,draft_id,channel) do nothing returning source_id into acquired;
  if acquired is null then raise exception 'unresolved_owner_test' using errcode='42501';end if;
  return new;
 end if;
 if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
  or new.draft_id is distinct from old.draft_id or new.draft_revision is distinct from old.draft_revision
  or new.language is distinct from old.language then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 if mode_name='external' then
  if new.channel is distinct from old.channel then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 end if;
 if new.status is not distinct from old.status then return new;end if;
 if not ((old.status='reserved' and new.status in ('attempting','blocked'))
     or (old.status='attempting' and new.status in ('accepted','failed','unknown'))) then
  raise exception 'invalid_attempt_transition' using errcode='42501';
 end if;
 if new.status in ('accepted','failed','blocked') then
  delete from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 else
  perform 1 from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 end if;
 return new;
end;
$function$
