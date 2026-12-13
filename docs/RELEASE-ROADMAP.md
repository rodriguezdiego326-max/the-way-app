# SOLAPATH release roadmap and execution history

Updated December 13, 2026 (Central). Continue authorized work without milestone approval pauses. Stop for genuinely required approval, inaccessible user-only operations, or an unresolved blocker. Never equate preparation, mocks, hosted checks, simulator checks, signing, or phone results.

## Current execution

| Work | State | Evidence / next action |
| --- | --- | --- |
| Build 312 former-household export | Complete, bounded phone scope | A/B/C and bilingual cancellation/retry/cleanup passed |
| Standalone preference RPC | Complete, bounded staging scope | Run 117: 16 live checks; independent cleanup |
| Full v8 app export integration | Complete in staging source | 70 categories / 523 fields; offline collection/delivery checks |
| Combined v8 hosted export | Complete, bounded staging scope | Run 118: 19 live checks; 24 offline groups; zero sessions afterward |
| Native v8 packaging and cache | In progress | Run 14 compiled; cache preflight found stale v7 assertion. Corrected and regression-covered; rerun pending |
| Signed v8 package | Blocked by signing UI | Codemagic branch loader errors after one reload/retry; no signing job submitted |
| Owner-only v8 TestFlight | Pending verified package | Existing one-person owner group only; no public release |
| Local draft privacy | Source candidate verified | Sensitive prefixes removed; account/visibility sweep; six tests, typecheck, lint and build pass; hosted offline suite next |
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

## Independent draft-privacy work

Branch `codex/a17-draft-privacy`: commits 8744b3b and 932cdef prevent sensitive draft content writes and sweep dormant own-account entries at launch/account switch/visible resume. Six focused tests pass; TypeScript, focused lint and web build pass. Server, signed app and phone are unchanged. The existing helper has development-screen callers only; do not infer a prior production disclosure. Full local-storage export, secure-storage/backup evidence and phone lifecycle qualification remain open.

## Temporary transcription pagination candidate

Separate source follow-on: terminal/cancel/failure cleanup now drains bounded pages instead of listing only the first page. Seven isolated tests cover 1,005 parts, failure/retry, invalid paths and progress limits. No hosted deletion or retention changes. Active-job concurrency, retry scheduling, account binding and native/device evidence remain open.
