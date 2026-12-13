-- Staging project axlfbhiedcrefyffmfvs ONLY. Exact disposable paths; no production migration.
DO $$ BEGIN
 IF (SELECT count(*) FROM auth.users WHERE (id,email) IN (
 ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'solapath-qualification-v2-a17-a@example.invalid'),
 ('540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid,'solapath-qualification-v2-a17-b@example.invalid'))) <> 2
 OR EXISTS(SELECT 1 FROM storage.buckets WHERE id='sermon-transcription-temp')
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects')
 THEN RAISE EXCEPTION 'staging storage preflight mismatch'; END IF;
END $$;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('sermon-transcription-temp','sermon-transcription-temp',false,1024,ARRAY['audio/mp4']);
CREATE POLICY a17_storage_probe_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-13 22:30:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a')) ;
CREATE POLICY a17_storage_probe_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-13 22:30:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a'));
CREATE POLICY a17_storage_probe_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-13 22:30:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a')) WITH CHECK (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-13 22:30:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a'));
CREATE POLICY a17_storage_probe_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='sermon-transcription-temp'
  AND now() < timestamptz '2026-12-13 22:30:00+00'
  AND auth.uid() IN ('86282b29-ff25-40d3-a971-19405976320d'::uuid,'540f37c1-1da3-4dab-b282-4873a72d3c07'::uuid)
  AND (storage.foldername(name))[1]=auth.uid()::text
  AND name IN (
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a',
   '86282b29-ff25-40d3-a971-19405976320d/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-1.m4a',
   '540f37c1-1da3-4dab-b282-4873a72d3c07/d7f67d1a-8176-40ef-95fd-c1ad15907359/part-0.m4a')) ;
