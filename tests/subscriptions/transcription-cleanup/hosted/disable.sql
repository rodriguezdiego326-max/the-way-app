DO $$ BEGIN IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='sermon-transcription-temp') THEN RAISE EXCEPTION 'synthetic objects remain; use Storage API cleanup first'; END IF; END $$;
DROP POLICY a17_storage_probe_select ON storage.objects;
DROP POLICY a17_storage_probe_insert ON storage.objects;
DROP POLICY a17_storage_probe_update ON storage.objects;
DROP POLICY a17_storage_probe_delete ON storage.objects;
