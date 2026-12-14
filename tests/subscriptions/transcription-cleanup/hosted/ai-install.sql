-- One short, isolated staging exercise. No grants on the original tables.
do $$ begin
 if (select count(*) from auth.users where (id,email) in
 (('86282b29-ff25-40d3-a971-19405976320d'::uuid,'solapath-qualification-v2-a17-a@example.invalid'),
 ('540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid,'solapath-qualification-v2-a17-b@example.invalid')))<>2
 or exists(select from auth.sessions) or exists(select from auth.refresh_tokens)
 or exists(select from storage.objects) or exists(select from pg_policies where schemaname='storage' and tablename='objects')
 or not exists(select from storage.buckets where id='sermon-transcription-temp' and not public and file_size_limit=1024 and allowed_mime_types=array['audio/mp4'])
 or now() >= '2026-12-14 06:32:00+00' then raise exception 'staging preflight mismatch'; end if;
end $$;
create table public.a17_probe_jobs (like public.sermon_transcripts including defaults including constraints including indexes);
create table public.a17_probe_parts (like public.sermon_transcript_parts including defaults including constraints including indexes);
alter table public.a17_probe_jobs add foreign key(user_id) references auth.users(id) on delete cascade;
alter table public.a17_probe_parts add foreign key(user_id) references auth.users(id) on delete cascade,
 add foreign key(user_id,recording_id) references public.a17_probe_jobs(user_id,recording_id) on delete cascade;
alter table public.a17_probe_jobs enable row level security;
alter table public.a17_probe_parts enable row level security;
revoke all on public.a17_probe_jobs,public.a17_probe_parts from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.a17_probe_jobs to authenticated;
grant select,insert,delete on public.a17_probe_parts to authenticated;
create function private.a17_probe_allowed(actor uuid,job text) returns boolean language sql stable security invoker set search_path='' as $$
 select now() < timestamptz '2026-12-14 06:40:00+00' and auth.uid()=actor
 and actor='86282b29-ff25-40d3-a971-19405976320d' and job in (
 'ea6d928b-e606-42af-970e-f6214ec4d8e1','ea6d928b-e606-42af-970e-f6214ec4d8e2')
$$;
revoke all on function private.a17_probe_allowed(uuid,text) from public,anon;
grant execute on function private.a17_probe_allowed(uuid,text) to authenticated;
create policy probe_jobs on public.a17_probe_jobs for all to authenticated
 using (private.a17_probe_allowed(user_id,current_job_id::text) and recording_id='test-'||current_job_id::text);
create policy probe_parts on public.a17_probe_parts for all to authenticated
 using (private.a17_probe_allowed(user_id,job_id::text) and recording_id='test-'||job_id::text);
create policy probe_audio on storage.objects for all to authenticated using (
 bucket_id='sermon-transcription-temp' and split_part(name,'/',1)=auth.uid()::text
 and private.a17_probe_allowed(auth.uid(),split_part(name,'/',2))
 and name=auth.uid()::text||'/'||split_part(name,'/',2)||'/part-0.m4a');
-- Append the reviewed guard with only the two relation names changed.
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
  perform 1 from public.a17_probe_jobs t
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
  perform 1 from public.a17_probe_jobs t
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
create trigger guard_transcript_part before insert or update on public.a17_probe_parts
for each row execute function private.guard_transcript_part();
create table public.a17_ai_relay (
 job uuid primary key, digest text not null check (digest ~ '^[0-9a-f]{64}$'),
 model text not null check(model='gpt-transcribe'), result text check(length(result)<=500),
 state text not null default 'pending' check(state in ('pending','claimed','done','error'))
);
alter table public.a17_ai_relay enable row level security;
revoke all on public.a17_ai_relay from public,anon,authenticated,service_role;
grant select, insert(job,digest,model), update(state,result), delete on public.a17_ai_relay to authenticated;
create policy relay_fixture on public.a17_ai_relay for all to authenticated
 using (private.a17_probe_allowed(auth.uid(),job::text));
update storage.buckets set file_size_limit=65536 where id='sermon-transcription-temp' and not public and file_size_limit=1024;
notify pgrst,'reload schema';
