# Supabase inquiry — submitted

Status: **SUBMITTED; provider diagnostic response pending.** The owner explicitly authorized sending the staging project ID, Run 15 timestamps, sanitized diagnostics and GitHub evidence links to Supabase Support. After submission, the dashboard displayed **“Support request sent”** and confirmed the ticket was logged for **SOLAPATH Staging V2**. The confirmation was recorded at 2026-12-12T01:01:52Z (December 11, 7:01 p.m. Central). This is the recording time, not a provider-issued ticket timestamp.

The dashboard showed no ticket number or case-specific URL. A later independent
mail review found Supabase's automatic acknowledgment: **ticket SU-592932**, sent
`2026-12-12T01:03:21Z` (December 11, 7:03 p.m. Central). The inspected thread
contains only that acknowledgment, not an expiration diagnostic. A-03 remains
blocked. No duplicate ticket or reply was sent.

Additional support project access was OFF before submission. No attachments or credentials were included. The earlier automatic approval rejection is resolved by the owner's explicit instruction and this verified submission; no alternate sending route was used.

Subject: Expiration-specific diagnostic for Edge gateway JWT rejection

Category: APIs and client libraries. Service: Edge Functions. Severity: Low. Client selection: JavaScript, with native Node.js fetch specified in the message.

## Submitted message

We are qualifying subscription-staging-api on isolated project axlfbhiedcrefyffmfvs (SOLAPATH Staging V2), version 1, with JWT verification enabled. The client is Node.js native fetch, not supabase-js.

A genuine Supabase-issued user bearer was accepted by Auth and the function before its original expiry. The exact same unmodified bearer was retained without refresh. Expiry: 2026-12-12T00:26:43Z. After a 65-second margin, checks completed at 2026-12-12T00:27:48.682Z:
- Auth: HTTP 403, explicit token-expired reason.
- Edge gateway: HTTP 401; response.headers.sb_error_code in provider logs: UNAUTHORIZED_ASYMMETRIC_JWT.
- PostgREST: HTTP 401, JWT expired.

The function accepted the earlier request; all 12 returned runtime files are unchanged. No key rotation, lifetime reduction, token refresh, checkout, production change or authentication weakening occurred.

The documented gateway code denotes general asymmetric-JWT validation failure. We need trusted evidence distinguishing expiration from signature, issuer, key-selection or other failures. Can you recover the expiry-specific cause for this existing request window, or identify a supported diagnostic field/log or configuration that preserves it without exposing credentials or disabling gateway JWT verification?

Request window: 2026-12-11T23:26:40Z to 2026-12-12T00:28:10Z. Original sanitized evidence: https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768/artifacts/16585982139
Review: https://github.com/rodriguezdiego326-max/the-way-app/blob/eb276dde7f415ffa0c374ea9b51b8a7c9ae9df6c/tests/subscriptions/evidence/A03-EXPIRY-RUN15-REVIEW.md

No credentials, bearer, refresh token, raw provider responses or private user data are included. Qualification remains blocked. Additional project access has not been granted; please advise if specific access is required.

## Qualification disposition

A-03 remains BLOCKED pending trusted expiry-specific Edge evidence. A-14 was
later [qualified separately with verified cleanup](A14-CLOSURE-2026-12-11.md);
production release remains BLOCKED. A fresh ticket/thread check during that
closure still found only the automatic acknowledgment and no diagnostic reply.
This correspondence does not authorize another workflow, grant support access,
change production or establish an A-03 PASS. [Run 15 evidence review](A03-EXPIRY-RUN15-REVIEW.md).
