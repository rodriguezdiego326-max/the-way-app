-- Only executed by the dedicated, brand-new local database image.
\set pgpass `echo "$POSTGRES_PASSWORD"`
ALTER ROLE supabase_auth_admin PASSWORD :'pgpass';
ALTER ROLE authenticator PASSWORD :'pgpass';
