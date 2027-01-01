-- No provider secret values stored. All secret inputs intentionally discarded.
CREATE TABLE vault.secrets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, description text);
CREATE VIEW vault.decrypted_secrets AS SELECT id,name,description, NULL::text AS decrypted_secret FROM vault.secrets;
CREATE FUNCTION vault.create_secret(secret text, name text DEFAULT NULL, description text DEFAULT '', key_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE new_id uuid;
BEGIN
 INSERT INTO vault.secrets(name,description) VALUES ($2,$3) RETURNING id INTO new_id;
 RETURN new_id;
END $$;
