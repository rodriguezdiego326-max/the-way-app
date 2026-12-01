# Build 198 — Membership preview

Version 0.3.1. Profile now offers Membership directly below Edit Profile for signed-in users, in English and Spanish.

Includes free/Personal Plus/Family plan descriptions, monthly/yearly Apple-localized prices, personal complimentary grant status and app-owner access, legal links, Apple subscription management, and retry/error states. Native catalog requests have a 15-second UI timeout. Trial copy only states current eligibility when Apple returns a qualifying seven-day free offer and eligibility.

This is a preview: checkout and customer restoration remain disabled. No payment, trial, entitlement enforcement, or changes to existing grants are introduced. Owner sandbox tools retain their authorization checks. Church grants do not count as personal grants. Paid subscription status is not represented by this grant-only lookup.

The self-only membership status RPC was deployed to the existing Supabase project. It takes no caller-supplied profile ID, rejects anonymous/missing identity requests, and returns only three boolean flags. Its public wrapper is SECURITY INVOKER; the private lookup has an empty search path. Existing underlying grant tables remain private.

Validation: TypeScript; ESLint; language contract; 17 Apple sandbox/client tests; 2 database access-boundary tests; 2 rendered UI tests (English interval/navigation and Spanish failure/retry); production Vite build; Capacitor iOS sync. Live RPC authenticated execution and anonymous privilege denial confirmed. Security advisor did not flag the new functions. Existing project-level advisory findings remain outside this change.

Codemagic rebuilds web assets with its configured client environment. Generated local web bundles are not part of this source change. No signed iOS build was produced locally; device appearance, Apple catalog retrieval, and external links still require TestFlight verification.

## Device checks
1. Install build 198, open Profile, and confirm Membership appears beneath Edit Profile, including on a regular member account.
2. Open Membership; verify access text, monthly/yearly prices, readable controls, scrolling and close/back behavior.
3. Switch to Spanish and repeat. Test refresh after a connection failure.
4. Confirm checkout remains disabled and legal/Apple management links open.

Apple sandbox AppTransaction failure is still unresolved (feedback FB25797217). This build does not claim to fix that error and is not approval to launch paid subscriptions.
