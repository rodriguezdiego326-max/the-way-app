-- Staging candidate only. Apply after the pinned church translation table
-- inside the isolated deletion rehearsal transaction. No deployment authority.
-- Only the deleted profile's attribution is cleared. Other attribution, shared
-- settings, the church cascade, RLS and write policies remain unchanged.
ALTER TABLE public.church_live_translation_settings
  DROP CONSTRAINT church_live_translation_settings_created_by_profile_id_fkey,
  DROP CONSTRAINT church_live_translation_settings_updated_by_profile_id_fkey,
  ALTER COLUMN created_by_profile_id DROP NOT NULL,
  ALTER COLUMN updated_by_profile_id DROP NOT NULL,
  ADD CONSTRAINT church_live_translation_settings_created_by_profile_id_fkey
    FOREIGN KEY (created_by_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD CONSTRAINT church_live_translation_settings_updated_by_profile_id_fkey
    FOREIGN KEY (updated_by_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
