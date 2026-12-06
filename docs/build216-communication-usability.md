# Build 216 — Communication Center usability, phase 1

Baseline: verified Build 215 main (2eaa1cd03d3f83a1622caf27914ba7cfe8c7c905). Source candidate only, version remains 215 until full phase and validation. No schema, API, consent, provider or delivery changes.

Implemented:
- Move emergency controls and audit history above campaign drafting.
- Read-only campaign status refresh on mount, focus/visibility and 30-second visible interval; existing request lock, response validation and generation confirmation still enforced. Refresh clears pending resume confirmation. Last-verified timestamp distinguishes status from last change. Never automatically pause, resume or send.
- Explicit production email/push lock labels (existing release invariant).
- Audit quick views replace filters; page-only activity counts do not claim total campaign metrics. Collapse raw identifiers; retain full UUID and one-tap actor filtering without guessing identity or role.
- Existing bilingual labels preserved and new labels translated. Existing RPC authorization, consent and delivery restrictions unchanged.

Next phases: server-authorized display names (current labels deliberately generic, not invented identity); bounded server summaries, audit retention policy, audited unknown outcome reconciliation with no automatic retry or unlock. Decide retention before deleting anything. Preserve Build 215 production pause.

Validation: existing isolated SQL and real local Supabase Auth workflows extended to this branch. Verify on device status refresh on mount/foreground, stale/unavailable state, resume confirmation resets, emergency control remains available, quick filters reset and match rows, page counts, actor filter and identifiers, Spanish labels, navigation and consent. No provider calls or production mutations needed. App build number unchanged until validation.
