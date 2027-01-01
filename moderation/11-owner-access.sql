-- The previous owner RPC already checks the active owner and AAL2.
-- Leave its authenticated UI route intact and revoke the anonymous execute grant.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.owner_portal_access() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.owner_portal_access() TO authenticated;
COMMIT;
