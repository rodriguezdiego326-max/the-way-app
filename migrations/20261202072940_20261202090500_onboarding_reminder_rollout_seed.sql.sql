-- Supplement to 20261202090000_onboarding_reminder_foundation.sql:
-- seed the single-row rollout switch (id = 1, mode = 'disabled').
-- The v5 spec requires exactly one row with id = 1; the foundation
-- migration created the table but this seed row was omitted.

INSERT INTO private.onboarding_reminder_rollout (id, mode)
VALUES (1, 'disabled')
ON CONFLICT (id) DO NOTHING;