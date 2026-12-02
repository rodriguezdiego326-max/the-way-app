/*
# Stage 1: Sandbox Purchase Persistence (verification-time diagnostic snapshot)

PREPARED, NOT APPLIED. This file mirrors design doc §9.1 exactly and exists as
the tracked record of the reviewed SQL. Per project tooling, schema is applied
ONLY through the database migration tool (inline SQL), never by files on disk;
when the user approves deployment, apply THIS FILE's contents verbatim as one
migration, then run the PLANNED-NOT-RUN tests in design doc §9.8 before
redeploying apple-subscription-sandbox.

1. New Table
- `private.apple_sandbox_transactions`
  - Append-only ledger of Apple SANDBOX transactions that passed full Apple
    signature verification in the owner-gated diagnostic function.
  - `transaction_id` text NOT NULL — Apple transactionId (digits).
  - `signed_date` timestamptz NOT NULL — Apple signedDate of THIS verified payload.
  - `signed_payload_hash` text NOT NULL — lowercase 64-char SHA-256 of the verified
    JWS payload string; audit anchor for the exact verified content.
  - `original_transaction_id` text NOT NULL — subscription lineage key.
  - `user_id` uuid NOT NULL — the authenticated caller whose verified
    appAccountToken matched; linkage is verified, never guessed.
  - `app_account_token` uuid NOT NULL — decoded token; MUST equal user_id (CHECK).
  - `environment` text NOT NULL CHECK = 'Sandbox' — the VERIFIED decoded value,
    passed explicitly by the edge function; NO column default, so a missing or
    different value cannot silently be relabeled as Sandbox.
  - `bundle_id` text NOT NULL CHECK = 'com.rfgforge.solapath' — same: verified
    decoded value passed explicitly, no default.
  - `product_id` text NOT NULL CHECK in the four SOLAPATH product ids.
  - `state` text NOT NULL CHECK ('active_sample','expired','revoked','superseded').
    This is a VERIFICATION-TIME SNAPSHOT, never current status.
  - `expires_at` timestamptz NOT NULL, `verified_at` timestamptz NOT NULL DEFAULT now().
  - UNIQUE (transaction_id, signed_date) — supports atomic insert-or-report.
2. Security
- RLS enabled. ALL table privileges revoked from PUBLIC, anon, authenticated,
  service_role. NO direct browser table access of any kind: no INSERT, no
  SELECT, no UPDATE, no DELETE, no policies (rows are reachable only through
  the RPC below and future owner+aal2 reporting RPCs).
- Write path: `public.record_apple_sandbox_transaction(p_transaction_id, ...)`
  — a PUBLIC-schema RPC so PostgREST resolution is unambiguous — SECURITY
  DEFINER, `SET search_path = ''`, every reference fully qualified to
  `private.apple_sandbox_transactions`, REVOKE EXECUTE from
  PUBLIC/anon/authenticated, GRANT EXECUTE to service_role ONLY. The edge
  function calls it through its service-role client after Apple verification;
  anon and authenticated roles cannot execute it at all.
- No UPDATE or DELETE path exists anywhere: append-only.
3. Foreign-key / account deletion interaction
- The `user_id` FK uses ON DELETE CASCADE rather than the default NO ACTION.
  Existing account deletion removes auth.users rows; a NO ACTION FK would make
  deletion fail for any user with recorded sandbox diagnostics. CASCADE
  ensures sandbox diagnostics can never block account deletion and never
  outlive the account.
4. Notes
- The parameter validation inside the RPC mirrors policy.ts gates as a second,
  independent layer on the trusted path. These checks SUPPLEMENT Apple
  signature verification carried out in the edge function; they do NOT prove
  Apple signed anything. Only the edge function's SignedDataVerifier
  (certificate chain, OCSP, signature, bundle/environment checks) can
  establish that; no database constraint or function check proves signature
  validity.
- Sandbox-only by name and by contract; nothing here grants app access
  (grantsAccess stays false) and nothing here is revenue.
- No top-level transaction control (the migration tool wraps in a transaction).
*/

CREATE TABLE IF NOT EXISTS private.apple_sandbox_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id text NOT NULL CHECK (transaction_id ~ '^[0-9]{6,25}$'),
  signed_date timestamptz NOT NULL,
  signed_payload_hash text NOT NULL CHECK (signed_payload_hash ~ '^[0-9a-f]{64}$'),
  original_transaction_id text NOT NULL CHECK (original_transaction_id ~ '^[0-9]{6,25}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app_account_token uuid NOT NULL CHECK (app_account_token = user_id),
  environment text NOT NULL CHECK (environment = 'Sandbox'),
  bundle_id text NOT NULL CHECK (bundle_id = 'com.rfgforge.solapath'),
  product_id text NOT NULL CHECK (product_id IN (
    'com.rfgforge.solapath.plus.monthly',
    'com.rfgforge.solapath.plus.annual',
    'com.rfgforge.solapath.family.monthly',
    'com.rfgforge.solapath.family.annual'
  )),
  state text NOT NULL CHECK (state IN ('active_sample','expired','revoked','superseded')),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apple_sandbox_tx_identity UNIQUE (transaction_id, signed_date)
);

CREATE INDEX IF NOT EXISTS apple_sandbox_tx_lineage_idx
  ON private.apple_sandbox_transactions (original_transaction_id, signed_date);

ALTER TABLE private.apple_sandbox_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.apple_sandbox_transactions
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_apple_sandbox_transaction(
  p_transaction_id text,
  p_signed_date timestamptz,
  p_signed_payload_hash text,
  p_user_id uuid,
  p_original_transaction_id text,
  p_app_account_token uuid,
  p_environment text,
  p_bundle_id text,
  p_product_id text,
  p_state text,
  p_expires_at timestamptz
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Every parameter is required and validated against the expected verified
  -- values. There are no defaults: a missing or wrong environment/bundle is
  -- rejected, never silently relabeled. These are defense-in-depth checks on
  -- the trusted path; they do not prove Apple signature validity (only the
  -- edge function's SignedDataVerifier does that).
  IF p_transaction_id IS NULL OR p_transaction_id !~ '^[0-9]{6,25}$'
     OR p_signed_date IS NULL
     OR p_signed_payload_hash IS NULL OR p_signed_payload_hash !~ '^[0-9a-f]{64}$'
     OR p_user_id IS NULL
     OR p_original_transaction_id IS NULL OR p_original_transaction_id !~ '^[0-9]{6,25}$'
     OR p_app_account_token IS NULL OR p_app_account_token <> p_user_id
     OR p_environment IS DISTINCT FROM 'Sandbox'
     OR p_bundle_id IS DISTINCT FROM 'com.rfgforge.solapath'
     OR p_product_id IS NULL OR p_product_id NOT IN (
       'com.rfgforge.solapath.plus.monthly',
       'com.rfgforge.solapath.plus.annual',
       'com.rfgforge.solapath.family.monthly',
       'com.rfgforge.solapath.family.annual'
     )
     OR p_state IS NULL OR p_state NOT IN ('active_sample','expired','revoked','superseded')
     OR p_expires_at IS NULL THEN
    RETURN 'rejected';
  END IF;

  BEGIN
    INSERT INTO private.apple_sandbox_transactions (
      transaction_id, signed_date, signed_payload_hash, original_transaction_id,
      user_id, app_account_token, environment, bundle_id, product_id, state, expires_at
    ) VALUES (
      p_transaction_id, p_signed_date, p_signed_payload_hash, p_original_transaction_id,
      p_user_id, p_app_account_token, p_environment, p_bundle_id, p_product_id, p_state, p_expires_at
    );
    RETURN 'stored';
  EXCEPTION WHEN unique_violation THEN
    IF (
      SELECT signed_payload_hash FROM private.apple_sandbox_transactions
      WHERE transaction_id = p_transaction_id AND signed_date = p_signed_date
    ) = p_signed_payload_hash THEN
      RETURN 'already_stored';
    END IF;
    RETURN 'conflict';
  END;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_apple_sandbox_transaction(text, timestamptz, text, uuid, text, uuid, text, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_apple_sandbox_transaction(text, timestamptz, text, uuid, text, uuid, text, text, text, text, timestamptz)
  TO service_role;
