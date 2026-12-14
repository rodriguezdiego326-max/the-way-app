# Normal Sermon Assistant integrated screen qualification

This offline suite composes the shipping recording detail and transcript screens,
transcription and insights hooks, transcription client, Edge handler, cleanup
queue/adapters, and IndexedDB recording/transcript store. A build-metafile check
rejects accidentally replacing the required application modules with mocks.

Run from the repository root:

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/transcription-cleanup/integrated-screen.test.mjs
```

The release suite includes all fourteen cases:

| Behavior | Checked result |
| --- | --- |
| English and Spanish consent/completion | Cancel sends nothing; confirmation runs two synthetic parts; overlap appears once; transcript survives screen remount. |
| English and Spanish cleanup recovery | Saved text remains accessible; retranscription stays unavailable until cleanup succeeds; cleanup retry adds no provider work. |
| Interruption before dispatch | Part two resumes without retranscribing part one. |
| Leaving during preparation | Late temporary parts are removed; original recordings remain. |
| Leaving during worker execution | Late results cannot recreate closed rows or save a local transcript. |
| Account changes | Prior text stays hidden; the new session cannot clean the old owner's job. |
| Foreign metadata/sign-out | Playback, transcript and transcription access are refused. |
| Durable completed-job queue | Remount preserves intent; the peer cannot drain it; the owner can. |
| Recording deletion | Remote failure preserves local data; a successful confirmed retry removes only the selected recording/transcript. |
| IndexedDB write failure | No false saved result; original audio remains; retry saves without repeating provider work. |
| Rapid confirmation | One job and one request per part. |
| Clipboard denial | Saved text remains with manual-copy guidance. |

React DOM runs in JSDOM. The actual IndexedDB store is exercised against the
pinned test-only fake-indexeddb implementation. Native file/playback calls, Auth,
database rows, Storage and provider responses are synthetic adapters. The actual
Edge handler runs inside a VM whose fetch is an in-process fixture. Node fetch,
sockets and DNS are blocked by the existing offline guard. This does not establish
browser WebKit behavior, native process death, hosted RLS/Storage behavior, real
provider behavior, audio fidelity, microphone behavior, Apple purchases or a
physical-iPhone PASS. Insights generation/study screens are outside this suite.

The account-switch case deliberately preserves the previous owner's unresolved
remote job instead of claiming cleanup under another identity. Durable recovery
for cancelled jobs after session loss remains a separate limitation. Only
completed jobs belong to the existing durable cleanup queue.

The separately verified native result is recorded in
`../evidence/SERMON-NATIVE-CLEANUP-PASS-2026-12-14.json`. It proves the actual Swift
registry/cache tests and unsigned plugin compilation on the unchanged native
source, not execution of these normal screens on an iPhone.
