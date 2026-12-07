# Build 220 security closure candidate

## Verified production inspection
117 authenticated SECURITY DEFINER functions inventoried; zero anonymous execution, 116 empty search paths. The exception is delete_my_sermon(uuid), which has explicit ownership checks. get_family_account_summaries delegates to private.is_family_account_member, which checks auth.uid() against family membership. These are static findings, not comprehensive runtime authorization tests.

Five private tables lack RLS: app_admins, church_admin_audit_log, church_group_invites, church_live_provider_config, church_study_delete_audit. All are postgres-owned; anon/authenticated lack direct read/write grants. church_live_provider_config retains service_role access (BYPASSRLS). No production changes applied.

## Proposed migration (requires isolated regression before production)
```sql
ALTER FUNCTION public.delete_my_sermon(uuid) SET search_path TO '';
ALTER TABLE private.app_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_admin_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_group_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_live_provider_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.church_study_delete_audit ENABLE ROW LEVEL SECURITY;
```
Do not force RLS or alter grants. Validate function dependencies, owner/MFA, family isolation, church invitations, study deletion, live-stream configuration, sermon deletion ownership and shared-note retention in isolated test database. Run advisor and verify campaign pause after approved deployment. This is a proposed SQL patch, not an applied or numbered migration.

## Android
Candidate versionCode 220, versionName 0.3.1, synchronized with Codemagic Android assertions. Confirm highest Play Console versionCode before signed build upload. Run signed bundle workflow and physical Android regression. iOS configuration remains 219. No public release submission or production communication activation.
