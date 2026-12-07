-- Candidate patch: apply to isolated database first; not a production migration.
ALTER FUNCTION public.delete_my_sermon(uuid) SET search_path TO '';
ALTER TABLE private.app_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_admin_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_group_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_live_provider_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_study_delete_audit ENABLE ROW LEVEL SECURITY;
