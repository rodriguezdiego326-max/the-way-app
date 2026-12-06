# Build 215 — audit history UI candidate

Source only; not a released build. The panel is collapsed initially and only reads the owner-gated communication_audit_history RPC when opened. It validates response scope, production lock flag, known enumerations, UUIDs, date values, page size and descending decimal cursor ordering. It does not invoke a send endpoint or modify records. A failed, unauthorized, absent or invalid RPC response clears visible records and shows unavailable instead of empty history. Closing invalidates pending responses and clears data. Refresh is explicit. Results are bounded to one page of 50; older events replace the page. Refresh returns to newest. Actor filter takes an exact UUID; no identity-directory lookup or name/email display. UTC dates are inclusive in the UI and converted to exclusive next-day backend bounds. No historical coverage is implied.

## Device and staging acceptance (not run)
1. Open/close, unavailable RPC, valid empty response, valid events; malformed payload or locked-flag mismatch must fail closed.
2. Filter by channel, event, actor UUID, inclusive UTC date; invalid range and invalid UUID show validation errors without RPC.
3. More than 100 events: verify older pages do not repeat or skip equal timestamp rows; apply/refresh restarts pagination. Change filters and verify stale rows hidden until applied.
4. Close during load, reopen, navigate away; stale requests cannot repopulate history. Test loss of MFA and unauthorized account on server; no direct audit access.
5. Switch English/Spanish; labels, outcomes and errors translated; timestamp stays UTC.
6. Confirm provider accepted is not delivery, rehearsal says nothing sent, no live email/push unlocked, existing draft/campaign workflows unchanged.
7. Run lint, typecheck, build and iOS sync before changing build number. SQL candidate remains uninstalled; isolated staging needed.
