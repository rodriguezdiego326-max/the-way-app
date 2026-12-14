do $$ begin
 if exists(select from storage.objects where bucket_id='sermon-transcription-temp')
 or exists(select from public.a17_probe_jobs) or exists(select from public.a17_probe_parts)
 then raise exception 'first clear test objects and rows through the scoped API'; end if;
end $$;
drop policy probe_audio on storage.objects;
drop policy transcription_active_insert on storage.objects;
drop policy transcription_active_update on storage.objects;
drop table public.a17_probe_parts;
drop table public.a17_probe_jobs;
drop function private.guard_transcript_part();
drop function private.transcription_accepts_object(text);
drop function private.a17_probe_allowed(uuid,text);
notify pgrst,'reload schema';
