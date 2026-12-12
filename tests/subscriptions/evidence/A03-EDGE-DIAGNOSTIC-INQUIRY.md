# Prepared Supabase inquiry — unsent

Status on December 11, 2026 Central: prepared in the Supabase dashboard for SOLAPATH Staging V2, with additional support project access OFF. Automatic approval review rejected submission because the continuation request did not explicitly authorize sending project identifiers and GitHub evidence links to Supabase Support. Nothing was sent. Explicit destination/payload approval is pending; see the [current readiness record](A14-READINESS-2026-12-11.md).

Subject: Expiration-specific diagnostic for Edge gateway JWT rejection

We are qualifying the existing protected Edge Function `subscription-staging-api` on isolated project `axlfbhiedcrefyffmfvs` (SOLAPATH Staging V2), version 1, with JWT verification enabled.

A genuine Supabase-issued user bearer was accepted by Auth and this function before its original expiry. The same unmodified bearer was retained without refresh. Its expiry was 2026-12-12T00:26:43Z. After a 65-second margin, checks completed at 2026-12-12T00:27:48.682Z:

- Auth: HTTP 403 with an explicit token-expired reason.
- Edge gateway: HTTP 401; provider log `response.headers.sb_error_code` classified as `UNAUTHORIZED_ASYMMETRIC_JWT`.
- PostgREST: HTTP 401 with `JWT expired`.

The function accepted the earlier request and all 12 returned runtime source files remain unchanged. We did not rotate keys, shorten the configured JWT lifetime, refresh the bearer, alter production, invoke checkout or disable authentication controls.

The documented gateway code identifies general asymmetric-JWT validation failure. We require trusted evidence distinguishing expiration from signature, issuer, key-selection or other validation failures. Please confirm whether the expiry-specific cause can be recovered for this existing request window, or identify a supported diagnostic field/log or configuration that preserves it without exposing credentials or disabling gateway JWT verification.

[Workflow and sanitized receipt](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768/artifacts/16585982139). No raw bearer, password, refresh token, API secret or private user data is included. Qualification remains blocked while this cause is unverified.
