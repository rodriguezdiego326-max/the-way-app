revoke delete on public.sermon_transcripts from authenticated;
drop policy a17_probe_close on public.sermon_transcripts;
drop policy a17_probe_read on public.sermon_transcripts;
drop policy transcription_active_insert on storage.objects;
drop policy transcription_active_update on storage.objects;
drop function private.a17_temp_active_ios316(text);
DROP POLICY a17_storage_probe_select ON storage.objects;
DROP POLICY a17_storage_probe_insert ON storage.objects;
DROP POLICY a17_storage_probe_update ON storage.objects;
DROP POLICY a17_storage_probe_delete ON storage.objects;

delete from public.sermon_transcripts where recording_id='a17-ios-316-live' and current_job_id='12df896f-8a98-44dc-9d52-7c8ff0d17851' and user_id in ('86282b29-ff25-40d3-a971-19405976320d','540f37c1-1da3-4dab-b282-4873a72d3c07');
update storage.buckets set file_size_limit=1024 where id='sermon-transcription-temp' and not public and file_size_limit=65536;
