-- Review candidate only. Apply transactionally alongside the original owner policies.
-- No grants to object tables and no alteration of read or cleanup permissions.
create function private.transcription_accepts_object(object_name text)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  path text[] := string_to_array(object_name, '/');
begin
  if owner_id is null or object_name is null or cardinality(path) <> 3
     or path[1] <> owner_id::text
     or path[3] !~ '^part-([0-9]|1[01])[.]m4a$' then
    return false;
  end if;
  -- SHARE conflicts with status/replacement updates as well as deletion.
  perform 1 from public.sermon_transcripts t
    where t.user_id = owner_id and t.current_job_id::text = path[2]
      and t.status = 'processing' and t.part_count > substring(path[3] from 6 for length(path[3])-9)::int
    for share;
  return found;
end $$;
revoke all on function private.transcription_accepts_object(text) from public, anon;
grant execute on function private.transcription_accepts_object(text) to authenticated;

create policy transcription_active_insert on storage.objects as restrictive
for insert to authenticated with check (
  case when bucket_id = 'sermon-transcription-temp'
       then private.transcription_accepts_object(name) else true end
);
create policy transcription_active_update on storage.objects as restrictive
for update to authenticated using (
  case when bucket_id = 'sermon-transcription-temp'
       then private.transcription_accepts_object(name) else true end
) with check (
  case when bucket_id = 'sermon-transcription-temp'
       then private.transcription_accepts_object(name) else true end
);

-- The Edge worker may return after a replacement. Its service role bypasses RLS.
create function private.guard_transcript_part()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.sermon_transcripts t
    where t.user_id = new.user_id and t.recording_id = new.recording_id
      and t.current_job_id = new.job_id and t.status = 'processing'
      and new.part_index >= 0 and new.part_index < t.part_count
    for share;
  if not found then
    raise exception 'Inactive transcription job' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.guard_transcript_part() from public, anon, authenticated;
create trigger guard_transcript_part before insert or update on public.sermon_transcript_parts
for each row execute function private.guard_transcript_part();
