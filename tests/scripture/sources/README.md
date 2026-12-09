# Pinned publisher evidence

These archives support offline source verification. They are test evidence and are not included in the app's emitted Bible assets.

- `web-2017-06-14-signed-html.zip` is a reproducible ZIP of the exact upstream `html/` directory from `TehShrike/world-english-bible` commit `68669ba3be9719ae4d1135b19d9e0b6587b7c356`. It preserves the publisher's historical signed checksum manifest and all source bytes. It is not claimed to be the original publisher ZIP.
- `spaRV1909_html.zip` and `spaRV1909_usfx.zip` are the exact archives retrieved from eBible.org on 2026-12-09. Publisher archive URLs can change; these pinned copies preserve the evidence for this release candidate.

Exact SHA-256, byte counts, source URLs, dates and signer evidence are in `../source-lock.json`. Source content is identified by the publisher as public domain; the archives preserve their notices. WEB's name-use and edition conditions are documented in `../../subscriptions/SCRIPTURE-PROVENANCE.md`.

The WEB snapshot archive is reproducible with Python's ZipFile: sorted relative file paths, ZIP_DEFLATED compression level9, timestamp `(2017,6,14,0,0,0)` for every entry, external attributes `0o100644 << 16`, and unmodified bytes. Do not refresh it from a mutable branch or new edition as part of CI.
