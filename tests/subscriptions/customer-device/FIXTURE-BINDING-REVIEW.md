# December 21: fixture binding and native feature route review

This evidence page is a review candidate for the existing owner-only Staging
delivery gate. Do not start another owner build, provision lasting fixtures,
reopen endpoints or merge these candidate files merely because checks passed.

## Actual Staging observations

- Fresh aggregate-only preflight: 4 Auth accounts and 4 profiles; 0 marked
  customer-device fixtures. No personal row contents queried.
- The modern publishable key is present and enabled. No key value is stored
  here. No service-role credential was retrieved for this check.
- Family profile and account membership ownership/role constraints inspected;
  active session predicate is a RESTRICTIVE policy, not a permissive bypass.
- family-fixture-binding-rehearsal.sql ran on the intended Staging V2 database
  as one rolled-back transaction. First run correctly threw 42501
  active_session_required at an inactive phase; the corrected assertion
  accepts that explicit refusal (or zero visible rows), never an unexpected
  active-user denial or an unauthorized row. **36/36 passed**: owner, adult,
  outsider, active closure lease, pending Auth removal, expired session and
  unaffected survivor, four household/member selectors each; active-only
  own-profile and peer-denial checks. Synthetic database claims are not
  cryptographically verified Auth sessions.
- Independent postflight: 4 original Auth accounts/4 profiles; zero
  rehearsal users/households, pending Auth, or closure leases. No permanent
  data changes. The three customer route entries remain v2 and platform JWT
  validation enabled; independent native SDK qualification gateway is closed
  at v4 (deny-all). Another workstream owns that separate SDK exercise.

## New candidate checks

- fixture-binding.mjs verifies already-provisioned exact owner/adult tokens
  against the actual Auth user route, server marker, recent creation time,
  correct own profile and locale, denied peer profile, exact Family owner
  and two membership rows; emits only public config bytes/digest and redacted
  receipt. 6/6 local simulated-response checks. Never emits bearer tokens or
  key. The actual two-device-fixture proof cannot run until those exact
  identities are provisioned; no live fixture binding is claimed.
- device-route-gate.mjs + staging-device-route.ts.template are review-only
  alternatives for the three closed Staging routes. 6/6 local tests:
  explicit capacitor://localhost OPTIONS preflight, allowlisted SDK headers,
  POST exact route/body guard, signed Auth user marker+UUID+email and time
  gate, response CORS replacement, fail-closed redirects and expiry.
  Supabase's browser Edge documentation confirms OPTIONS handling is
  needed for browser invocations:
  https://supabase.com/docs/guides/functions/cors
  The earlier server-only route template rejected every OPTIONS request.
  Do not enable wildcard CORS, disable platform JWT verification, remove
  independent handler session/consent/ownership/provider checks, or assume
  an origin authenticates a user. Actual native WebView and platform gateway
  behavior must be qualified with an exact live configured route. The
  separate concurrent device-host candidate supplied the stricter operator
  binding shape; this updated alternative uses that exact creation timestamp
  and explicit disabled release/provider/family mutation flags, a two-hour
  maximum route window and the actual modern publishable key. Choose one
  reviewed source and qualify it through the actual gateway; do not deploy both.

## Gate still open

Provision only exact fresh disposable identities after coordination with
the owner-delivery workstream; no actual users now. Bind source, verified
fixture configuration digest, actual key and time-limited routes, verify
actual gateway preflight and signed calls, obtain fresh live Apple
owner-only inventory and unused build number; then one previously scoped
owner-only signed run if all requirements align. Keep all commerce disabled.
No new Codemagic run, checkout, Apple upload, tester change, or production
change occurred in this review.

