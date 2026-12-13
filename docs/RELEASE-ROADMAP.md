# SOLAPATH release roadmap and execution history

Updated December 13, 2026 (Central). Continue authorized work without milestone approval pauses. Stop for genuinely required approval, inaccessible user-only operations, or an unresolved blocker. Never equate preparation, mocks, hosted checks, simulator checks, signing, or phone results.

## Current execution

| Work | State | Evidence / next action |
| --- | --- | --- |
| Build 312 former-household export | Complete, bounded phone scope | A/B/C and bilingual cancellation/retry/cleanup passed |
| Standalone preference RPC | Complete, bounded staging scope | Run 117: 16 live checks; independent cleanup |
| Full v8 app export integration | Complete in staging source | 70 categories / 523 fields; offline collection/delivery checks |
| Combined v8 hosted export | Complete, bounded staging scope | Run 118: 19 live checks; 24 offline groups; zero sessions afterward |
| Native v8 packaging and cache | Complete within simulator scope | Run 15: 14 native cases passed; verified immutable receipt; unsigned build only |
| Signed v8 package | Blocked by signing UI | Codemagic branch loader errors after one reload/retry; no signing job submitted |
| Owner-only v8 TestFlight | Pending verified package | Existing one-person owner group only; no public release |
| v8 physical iPhone | Pending owner device | Focused exports/cancel/retry/cleanup after installation |

## Remaining main areas

| Area | Sections | Outstanding scope |
| --- | --- | --- |
| Export and retention | 5 | Complete integrated delivery/device testing; remaining subject-response coverage (69 earlier candidates plus one new relation, not 70 separate builds); four contributor cases; six storage/provider scopes; 15 retention decisions |
| Session expiration | 1 | Provider evidence attributing Edge rejection to expiration; SU-592932 |
| Apple subscriptions | 3 | Genuine purchase, restore, lifecycle; FB25926960 remained open at last review |
| Security and release | 4 | Scoped security review, hosted restore/recovery proof, final device regression, product/rights/privacy decisions |

These are practical work sections, not a fixed test/build count or completion percentage. Open external cases require fresh review before claiming changed status. Android and external encoder development remain paused.

## Execution history

- Build 312: bounded former-household invitation export phone qualification complete.
- Run 116: standalone live checks passed; receipt upload failed due directory mismatch. Corrected without weakening controls.
- Run 117: standalone preference qualification and receipt retention passed; independent cleanup verified.
- v8 integration: full staging app export gained existing preferences with explicit false/empty handling, exact fields and cancellation/isolation protections.
- Run 118: exact A/B/C 70-category hosted exports passed; immutable sanitized receipt and separate postcheck retained.
- Native Run 14 (49113390404): 334 tests and five packaging tests passed; unsigned app compiled. Cache inspection stopped before simulator execution because a stale v7/69 assertion rejected v8/70. Shared preflight validator now tested locally before hosted rerun.
- Release offline Run 14 (49113390393): dependency audit, typecheck, lint, language/scripture checks, release closure and web build all passed.
- Codemagic: branch-loading dialog failed again after one reload/retry. No signing submitted; Build 312 remains installed.
- Support inbox review: exact-case searches found the existing Supabase acknowledgement and Apple DTS response, no newer matching resolution.

## Source and approval boundaries

Production changes, public release and unresolved policy decisions are not implied by staging evidence. Existing staging-only build/distribution scope is retained. Credentials stay in protected workers; sanitized evidence is committed. User device checks remain user-only. Keep dated updates here and detailed records in the coverage/release checkpoints.

## Latest independent progress

- Native Run 15 (`49113927038`) passed 14 cases at source b30cd35; original receipt retained. Release Run 15 also passed.
- Local draft branch `codex/a17-draft-privacy`, source 3022c8c: sensitive prefix fix and current-account lifecycle sweep; six targeted tests and all 1,018 hosted release tests passed (Run 16, 49114440018). Not merged, deployed or phone-qualified.
- Email enrollment/unsubscribe candidate branch `codex/a17-email-history-export`, source 321cb1e: read-only main/staging schema review, five-field requester projection and five offline database groups passed. No hosted writes. At most one retained record per table/account; no complete-history claim. Next: bounded staging installation/independent verification/genuine client checks, then full integration.
- Codemagic branch loader remains blocked; no signing submitted. No newer matching support-email resolution found. The 69 prior delivery-scope candidates remain open: preference hosted/source progress and two new offline projections do not substitute for final delivery evidence.

## Email-history follow-on

- Installed staging-only packet 6bb40121c0dd5ac0a99096f39ce6e8a7748a0ed7c6178160205d5586a672dd80; two inert private tables/four synthetic rows and a scoped RPC. No dispatch or production mutation. Independent install verification passed.
- Standalone Run 119 (49115640607), source 261329c: all 16 offline and 16 genuine-client checks passed; original sanitized receipt retained. Independent 13:31:01 UTC postcheck confirmed zero sessions/refresh tokens and unchanged v8 baseline.
- Full v9 integration: 72 categories / 528 allowed fields. 26 offline groups and 30 UI/delivery checks passed; full combined hosted run is next. Native source binding and a signed/device delivery remain open.
- Keep signing v8 source and follow-on v9/draft candidates separately reviewable. Prefer one latest qualified owner-only build once signing is available; do not claim an installed v9 app.

## Combined v9 qualification — December 13, 2026

- Run 120 (49116285014), source 86669f1: all 26 offline groups and 19 hosted checks passed, including exact 72-category exports for A/B/C. Original receipt and archive digest retained. Independent 13:40:49 UTC postcheck passed with zero sessions/refresh tokens and preserved baseline.
- v9 native preparation binds nine collector modules to the qualified source, validates 72 categories/528 allowed fields, and preserves the previously qualified cleanup code. 343 guarded tests, five packaging tests and typecheck passed locally. Hosted simulator and broad release checks are next.
- Build 312 remains the installed phone-qualified app. Signing remains blocked by the observed Codemagic branch-loader failure; no further automatic retry this turn.

## Independent follow-on checks and next policy decision

- Release Run 17 (49116810191) completed successfully at source d668eee: 1,012 tests plus audit, TypeScript, lint, language/scripture checks and web build passed.
- Separate cleanup source d48ffb14c97877900f7ea294ccca0d00af8f1282 passed all 1,025 tests and every release step in Run 18 (49117044708). This includes the six draft tests and seven temporary-audio tests. No hosted audio deletion or deployment.
- Native Run 16 (49116810180) passed all 14 filesystem/lifecycle cases at 13:50:40 UTC. Original receipts and verified archive digest are retained; see docs/staging-v9-native-qualification.md. Real native Filesystem, simulated Share callbacks; no signed/device qualification.
- Next retention decision is scoped in docs/retained-unsubscribe-test-policy-proposal.md. Policy remains unapproved and no purge is enabled.

## Approved retention period and isolated implementation — December 13, 2026

Owner continuation accepts the proposed 90-day expiry/last-use period for retained unsubscribe-test detail. It does not close the broader communications retention scope or enable production deletion. A disabled private candidate now checks exact age, row identity, holds, branded-token overlap and batch atomicity. Nine local groups pass; a separate PostgreSQL concurrency/restore rehearsal is being run. Main-project access was function metadata only. Production and staging data remain unchanged.

- Isolated retention Run 1 (49151665534), source 673defe8: nine local/CI groups plus five PostgreSQL checks passed. Receipt retained and archive hash independently verified. No production activation or physical backup recovery claim.
- Codemagic rechecked around 1:14 p.m. Central: same branch-loader error; dialog cancelled, no job submitted. Prepared docs/codemagic-branch-loader-support-draft.md for the in-app support channel. Sending requires the owner’s explicit authorization for external communication.
- Next technical work remains the private hosted adapter, authoritative holds and real restore proof, then reviewed dry-run and activation. The period approval alone does not close the communications retention scope.

## Codemagic support submitted — December 13, 2026

Owner authorized the prepared report. Submitted once through Contact us; ticket #25282 was visibly confirmed with the full report and account email. No credentials, attachments or customer exports were sent. No configuration, billing, signing or distribution change authorized. Signing remains pending provider resolution; no new build submitted.

## Retention timeout and isolation hardening

Planning/apply now require caller-established bounded deadlines and READ COMMITTED; stale snapshot modes are rejected. Ten local groups pass. PostgreSQL timeout rollback checks are added for verification. Main-project metadata confirmed no custom delete triggers/incoming FKs on the target; branded fallback has audit/guard dependencies still outside the minimal fixture. No production or staging writes.
