-- Read-only assertions against the authenticated Staging event history from December 16, 2026 Central.

do $tests$
declare
  actor constant uuid := '38bd8279-0a13-462b-9563-45d5c830ea5d';
  original_end constant timestamptz := '2026-12-17 01:48:46+00';
  before_renewal jsonb := billing_candidate.staging_sandbox_membership_at(actor, '2026-12-17 01:48:47.620+00');
  after_renewal jsonb := billing_candidate.staging_sandbox_membership_at(actor, '2026-12-17 01:49:28.597+00');
  after_expiry jsonb := billing_candidate.staging_sandbox_membership_at(actor, '2026-12-17 01:14:35+00');
begin
  if before_renewal ->> 'plan' is distinct from 'free'
      or before_renewal ->> 'familyAccess' is distinct from 'false'
      or (before_renewal ->> 'renewalCheckUntil')::timestamptz is distinct from original_end + interval '30 seconds' then
    raise exception 'Missing bounded pending state without granting Family before the signed renewal';
  end if;
  if after_renewal ->> 'plan' is distinct from 'family'
      or after_renewal ->> 'familyAccess' is distinct from 'true'
      or (after_renewal ->> 'expiresAt')::timestamptz is distinct from '2026-12-17 01:53:46+00'::timestamptz
      or after_renewal ->> 'renewalCheckUntil' is not null then
    raise exception 'Verified Apple renewal did not extend Family and clear pending';
  end if;
  if after_expiry ->> 'plan' is distinct from 'free'
      or after_expiry ->> 'renewalCheckUntil' is not null then
    raise exception 'Confirmed Apple expiration did not immediately suppress pending';
  end if;
  if billing_candidate.staging_sandbox_membership_at('00000000-0000-4000-8000-000000000001', original_end) is not null
      or has_function_privilege('authenticated','billing_candidate.staging_sandbox_membership_at(uuid,timestamptz)','execute')
      or has_function_privilege('anon','public.get_my_staging_sandbox_membership()','execute')
      or not has_function_privilege('authenticated','public.get_my_staging_sandbox_membership()','execute') then
    raise exception 'The fixture boundary or membership privilege changed';
  end if;
end
$tests$;
