# Combined Staging billing watch — review evidence
December 20, 2026. Read-only Staging V2 (axlfbhiedcrefyffmfvs). No production access, deployment, entitlement changes, new purchase, Apple settings, customer data or new scheduled task.

Existing Staging alert, original unchanged source a80eb9e473a82f5c8fc5adba92b7d1a26c945312, blob 7a6c62ce25bcf845c09903ef3942b1e21d180382. Regular Sandbox watch from 6991be0fe9f8cd519c00a6289fbd9d5c3f5ffb78, blob cf8b8d76180d83e513e62cd036e072583ed993fd. Both transactions begin READ ONLY and end ROLLBACK. Independently verify both before running them. Never substitute other source or project.

Real aggregate read Dec 20 2:37 p.m. Central:
- Existing Staging: QUIET, Free / MATCHED, billing disabled, no ready/expired-lease or new review queues, unchanged 6 quarantine and 3 review baseline.
- Regular app: CURRENT_RECEIPT_OVERDUE, scope verified, 27 recorded / zero current, 4 historical unmatched, 1 recent unmatched, latest paid end 2:18:05 p.m. and notice received 2:17:52.519215 p.m.
- Both connector envelopes decoded in memory using the unchanged existing decoder and new regular decoder. The regular issue is flagged even when alternate Staging is quiet. The current exact known incident is suppressed through 8:37:06 p.m. Central; new periods, added gaps or different status aren't covered by that suppression. This is an operational observation, not evidence of Apple signed grace, actual access, or a fix.

The standalone decoder uses a closed state set, named-column single-row shape, strict JSON boundary parsing, expected field set, typed counts/times, and contradicting-state detection. It never prints raw response data or individual receipt IDs. Routine pending and pre-boundary states do not prove entitlement. Matched current periods do not clear historical gaps. Known baseline of four historical gaps is a diagnostic comparison, not acceptance.

Rehearsal: 39/39 Node decoder and classification tests passed (including malformed connector envelopes, contradictory status, exact threshold and known-incident suppression). Decoder reproduced the actual 2:37 p.m. live result. No new SQL test counts credited.

Integrate by preserving the original task's source, project, schedule, existing alert logic and six-hour de-duplication; append the independently pinned regular query. Do not start a new task or alter checkout. For the additional watch, alert only on new verified incident identity or increasing historical gap, after exact known-incident / six-hour suppression. State explicitly that the existing Staging status is different. For a query/parse failure retry only that source once; never claim combined healthy if either source unavailable. Do not ask user to manipulate the phone unless the next distinct test truly requires it. The live scheduled task must demonstrate actual run, delivery and operator acknowledgement/recovery separately; offline parser and routing verification aren't proof of notification delivery.
