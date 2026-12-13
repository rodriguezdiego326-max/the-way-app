# Local draft privacy candidate

December 13, 2026. Source-only remediation on `codex/a17-draft-privacy`; not merged into the qualified v8 branch, deployed, signed or phone-tested.

The prior `sensitive: true` path saved the first 50 characters in localStorage. It now performs no content write and removes the prior entry for that same draft. Loading a legacy sensitive envelope never returns its text and attempts removal. Ordinary drafts retain account-scoped round trips; no cross-account/global fallback was added. Missing flags, wrong ownership, invalid dates, future dates and drafts at or beyond the existing seven-day threshold are rejected.

Six tests execute the actual transpiled productionEngine module against isolated storage: sensitive short/long/empty writes, legacy prefixes, A/B/global isolation and ordinary round trip, malformed/foreign/expired envelopes, storage failures, and dormant account-scoped sweeping. TypeScript and focused lint pass.

Current source references saveDraft/loadDraft only from the development Phase10TestScreen. This fixes a helper defect; it does not prove a production-screen disclosure occurred or complete local-draft coverage.

A separate App lifecycle effect sweeps only the recovered account UUID at launch/account change and visible-page resume. It removes expired, sensitive and malformed own drafts; peer/global values are untouched. This is local cache housekeeping, not server authentication or proof of physical iOS resume behavior.

Remaining: authenticated identity binding of any future production caller, device persistence/backup behavior, consent cleanup and optional export of drafts/device preferences. A storage removal failure suppresses returned content but can leave existing bytes until storage becomes available; no secure-erasure claim. Global legacy drafts are not assigned to an account. No new retention period or automated account-wide deletion is introduced.
