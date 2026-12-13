-- Offline schema adapter from the reviewed actual table. NOT a deployment script.
-- Expects auth.users; does not install production consent/enrollment side effects.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE private.communication_preferences (
 profile_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 channel text NOT NULL CHECK(channel IN ('in_app','email','push')),
 opted_in boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(profile_id,channel)
);
ALTER TABLE private.communication_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.communication_preferences FROM PUBLIC,anon,authenticated,service_role;
