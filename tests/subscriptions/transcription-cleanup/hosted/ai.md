## Live AI transcription · Both synthetic phrases passed

[Run 49224883712](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49224883712) at [ac82b7d](https://github.com/rodriguezdiego326-max/the-way-app/commit/ac82b7d98012a74787ec8b12074bf59ba1eadd1c) passed 16 offline checks and two live GPT-Transcribe requests. The English clip lasted 3.259 seconds and the Spanish clip 3.486 seconds. The provider and temporary staging function returned HTTP 200 for each. Both nine-word phrases matched after normalizing case, punctuation and spacing. No personal audio was used. [Preflight](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49224527490) generated the two checksums without provider calls.

The app client ran in CI with synthetic AAC in place of microphone input. A temporary Supabase Edge Function checked the job and file digest, then used a staging table to request transcription from a GitHub runner holding the existing API credential. The runner verified the staged bytes before sending audio. This exercised real staging Auth, Storage, database, Edge execution and OpenAI. The direct Edge-to-provider credential path, iPhone cloud upload and long recordings remain unverified.

The two clips total 6.745 seconds. At the [published model rate](https://developers.openai.com/api/docs/models/gpt-transcribe) of $0.0045 per minute the duration estimate is $0.000506 before rounding. Even rounding each up to a full minute gives $0.009 against the $1 cap. Actual billing was not read.

The saved parts matched the responses and both jobs closed. The delayed check passed. Staging migrations 20261214060950 and 20261214061211 installed and retired the test tables and access rules. The original transcript fingerprints matched. The bucket returned to private with a 1,024-byte cap. No objects, sessions, refresh tokens or temporary policies remained. The temporary function was removed and the single-run workflow disabled. Production and TestFlight were unchanged.

**Next milestone** — Verify the direct staging function to provider connection using a staging-scoped secret and the same synthetic samples before testing an integrated iPhone build.
