# SOLAPATH Apple sandbox notification receiver correction

Status: diagnostic update deployed; controlled Apple TEST queued. Successful delivery has not yet been verified.

Date: December 11, 2026 (America/Chicago). Evidence timestamps below use UTC.

## Scope

- Repository: `rodriguezdiego326-max/the-way-app`
- Branch: `codex/ios-subscription-hosted-sandbox-notifications`
- Supabase project: `tmdozaxdvammarxsxjai`
- Function: `apple-sandbox-notifications`
- Diagnostic source commit: `b42b509fa9a061d2e7bc458b1f0a948265e3437f`
- Diagnostic deployment: version 2, bundle SHA-256 `625fe49e5902879faf71ed6619a6e6d9bfe1eec4be29c4ab1eac0ee32dd2e84b`
- Deployed files were read back and exactly matched the tested source.

## Established baseline

The previous Codemagic run [6b1c343cdbc5e1154478d521](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1c343cdbc5e1154478d521?open-step=build-step-4) requested one Apple sandbox TEST between 2026-12-11T18:07:33.728Z and 18:07:39.316Z. Apple reported `UNSUCCESSFUL_HTTP_RESPONSE_CODE`. Supabase independently recorded POST /functions/v1/apple-sandbox-notifications returning HTTP 400 at 18:07:34.587Z. Version 1 recorded no rejection reason.

## Requirements and implementation

Apple sends V2 TEST notifications as a JSON POST containing `signedPayload` (JWS). The TEST API sandbox endpoint targets the configured sandbox receiver. Apple considers HTTP 200–206 successful. Delivery status must be checked separately with the returned token.

The receiver uses the pinned Apple SDK 3.1.0 `SignedDataVerifier`, Apple Root CA G3 with its pinned SHA-256, online certificate checks, the exact SOLAPATH bundle ID, and `Environment.SANDBOX`. Version 2 preserves all existing acceptance checks and adds structured, bounded logs for each rejection condition. Logs contain fixed reason/status names and a payload hash; they never contain a JWS, raw body, certificate chain, authorization header, credential, SDK error message, stack or cause.

The request script sends at most one TEST POST per run and uses bounded read-only status polling. Failure output can now include a syntactically validated payload hash to correlate a rejection without exposing the payload. Codemagic now runs the complete receiver/security regression set before sending the TEST.

## Verified checks

| Check | Evidence |
| --- | --- |
| Receiver/subscription/request security suite | 135 passed, 0 failed, 0 skipped |
| Membership behavior | 4 passed, including disabled checkout |
| App TypeScript check | Passed |
| Strict isolated policy/receiver TypeScript check | Passed |
| GitHub CI | [Run 48854513421](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48854513421), successful; includes Deno entrypoint check |
| Live unsupported method | HTTP 405, empty body, 19:02:56.732Z |
| Live wrong content type | HTTP 415, empty body, 19:03:00.879Z |
| Live forged signature | HTTP 400, empty body, 19:03:04.144Z; sanitized log reports `INVALID_CERTIFICATE` |
| Deployment verification | All three deployed files exactly match the tested version 2 bundle |
| Receipt storage baseline | Zero receipts; RLS enabled |
| Client isolation | `anon` and `authenticated`: no schema usage, no table SELECT/INSERT, no public/private writer execution |
| Server restriction | Service role may call the narrow receipt writer; no direct SELECT/INSERT on the receipt table |
| API bridge | SECURITY INVOKER; private writer uses an empty search path |
| Duplicate and persistence behavior | Exact duplicate returns success; conflicting payload and failed/ambiguous persistence return 503 in regression tests |

Project-wide Supabase checks completed. Existing unrelated findings remain outside this receiver change: authenticated SECURITY DEFINER callability (117 findings), RLS init-plan performance (196), duplicate index (1), and multiple permissive policies (6). These are not a claim that project-wide security is fully cleared. No database schema or grant change was made.

## Controlled Apple verification

Diagnostic run [6b1c48b1dbc5e1154478ddca](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1c48b1dbc5e1154478ddca) is queued for a free Mac mini M2. It has not sent its TEST yet. No duplicate run was started.

Pending: exact rejection condition, any corrective policy change, successful Apple delivery, and matching verified HTTP 200/database receipt.

## Preserved boundaries

No production checkout enablement, purchase, production subscription entitlement write, trust-root change, signature bypass, environment broadening, secret export, or new paid service was performed. Only the sandbox TEST receiver was deployed.

## Primary references

- [Apple: Request a Test Notification](https://developer.apple.com/documentation/appstoreserverapi/request-a-test-notification)
- [Apple: CheckTestNotificationResponse](https://developer.apple.com/documentation/appstoreserverapi/checktestnotificationresponse)
- [Apple: Responding to notifications](https://developer.apple.com/documentation/appstoreservernotifications/responding-to-app-store-server-notifications)
- [Apple SDK](https://github.com/apple/app-store-server-library-node)
- [Supabase function authentication](https://supabase.com/docs/guides/functions/auth-headers)
- [Supabase SECURITY DEFINER advisory](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)

