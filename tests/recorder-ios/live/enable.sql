-- Staging project axlfbhiedcrefyffmfvs ONLY. Exact disposable paths; no production migration.
DO $$ BEGIN
 IF (SELECT count(*) FROM auth.users WHERE (id,email) IN (
 ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'solapath-qualification-v2-a17-a@example.invalid'),
 ('540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid,'solapath-qualification-v2-a17-b@example.invalid'))) <> 2
 OR NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='sermon-transcription-temp' and not public and file_size_limit=1024)
 OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='sermon-transcription-temp')
 OR EXISTS(SELECT 1 FROM public.sermon_transcripts WHERE recording_id='a17-ios-316-live' or current_job_id='12df896f-8a98-44dc-9d52-7c8ff0d17851')
 OR EXISTS(SELECT 1 FROM auth.sessions)
 OR EXISTS(SELECT 1 FROM auth.refresh_tokens)
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' and tablename='sermon_transcripts' and cmd in ('ALL','DELETE'))
 OR NOT (select relrowsecurity from pg_class where oid='storage.objects'::regclass)
 OR (select allowed_mime_types from storage.buckets where id='sermon-transcription-temp') is distinct from ARRAY['audio/mp4']::text[]
 OR has_table_privilege('authenticated','public.sermon_transcripts','DELETE')
 OR NOT (select relrowsecurity from pg_class where oid='public.sermon_transcripts'::regclass)
 OR now()>=timestamptz '2026-12-14 01:51:00+00'
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects')
 THEN RAISE EXCEPTION 'staging storage preflight mismatch'; END IF;
END $$;

update storage.buckets set file_size_limit=65536 where id='sermon-transcription-temp' and not public and file_size_limit=1024;
insert into public.sermon_transcripts(user_id,recording_id,status,current_job_id,part_count) values
('86282b29-ff25-40d3-a971-19405976320d','a17-ios-316-live','processing','12df896f-8a98-44dc-9d52-7c8ff0d17851',2),('540f37c1-1da3-4dab-b282-4873a72d3c07','a17-ios-316-live','processing','12df896f-8a98-44dc-9d52-7c8ff0d17851',1);
create policy a17_probe_read on public.sermon_transcripts for select to authenticated using (user_id=auth.uid() and user_id='86282b29-ff25-40d3-a971-19405976320d' and recording_id='a17-ios-316-live' and current_job_id='12df896f-8a98-44dc-9d52-7c8ff0d17851' and now()<timestamptz '2026-12-14 01:58:00+00');
create policy a17_probe_close on public.sermon_transcripts for delete to authenticated using (user_id=auth.uid() and user_id='86282b29-ff25-40d3-a971-19405976320d' and recording_id='a17-ios-316-live' and current_job_id='12df896f-8a98-44dc-9d52-7c8ff0d17851' and now()<timestamptz '2026-12-14 01:58:00+00');
grant delete on public.sermon_transcripts to authenticated;
CREATE POLICY a17_storage_probe_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-14 01:58:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a')) ;
CREATE POLICY a17_storage_probe_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-14 01:58:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a'));
CREATE POLICY a17_storage_probe_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-14 01:58:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a')) WITH CHECK (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-14 01:58:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a'));
CREATE POLICY a17_storage_probe_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-14 01:58:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/12df896f-8a98-44dc-9d52-7c8ff0d17851/part-0.m4a')) ;
create function private.a17_temp_active_ios316(object_name text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  path text[] := string_to_array(object_name, '/');
begin
  if now()>=timestamptz '2026-12-14 01:58:00+00' or owner_id not in ('86282b29-ff25-40d3-a971-19405976320d','540f37c1-1da3-4dab-b282-4873a72d3c07') or path[2]<>'12df896f-8a98-44dc-9d52-7c8ff0d17851' or owner_id is null or object_name is null or cardinality(path) <> 3
     or path[1] <> owner_id::text
     or path[3] !~ '^part-([0-9]|1[01])[.]m4a$' then
    return false;
  end if;
  -- SHARE conflicts with status/replacement updates as well as deletion.
  perform 1 from public.sermon_transcripts t
    where t.recording_id='a17-ios-316-live' and t.user_id = owner_id and t.current_job_id::text = path[2]
      and t.status = 'processing' and t.part_count > substring(path[3] from 6 for length(path[3])-9)::int
    for share;
  return found;
end $$;
revoke all on function private.a17_temp_active_ios316(text) from public, anon;
grant execute on function private.a17_temp_active_ios316(text) to authenticated;

create policy transcription_active_insert on storage.objects as restrictive
for insert to authenticated with check (
  case when bucket_id = 'sermon-transcription-temp'
       then private.a17_temp_active_ios316(name) else true end
);
create policy transcription_active_update on storage.objects as restrictive
for update to authenticated using (
  case when bucket_id = 'sermon-transcription-temp'
       then private.a17_temp_active_ios316(name) else true end
) with check (
  case when bucket_id = 'sermon-transcription-temp'
       then private.a17_temp_active_ios316(name) else true end
);
