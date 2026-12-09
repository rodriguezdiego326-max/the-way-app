# Offline Scripture: verified source editions and conversion corrections

Date: 2026-12-09. Scope: SOLAPATH's 66-book offline WEB and RV1909 readers. This closes the source-comparison work for those reader assets. It does not enable billing or approve other library resources, user-supplied content, AI retrieval, recordings, or unlicensed translations.

## Result

| Independent comparison | WEB | RV1909 |
|---|---:|---:|
| Books | 66 | 66 |
| Chapters | 1,189 | 1,189 |
| Nonempty numbered verses | 31,098 | 31,084 |
| Differences from the pinned publisher text after correction | 0 | 0 |
| Empty publisher verse markers, recorded without invented text | 5 | 18 |
| Separately positioned headings | 143 | 0 |

The [machine-readable result](../scripture/verification-2026-12-09.json), [source lock](../scripture/source-lock.json), and archived original source bytes are committed with the candidate. The independent verifier reads publisher HTML and RV1909 USFX; it does not call the converters or compare the app only to a newly generated internal baseline.

## WEB: historical June 14, 2017 source

The former converter read TehShrike's intermediate JSON. The recovered source is the `html/` directory at [upstream revision 68669ba3be9719ae4d1135b19d9e0b6587b7c356](https://github.com/TehShrike/world-english-bible/tree/68669ba3be9719ae4d1135b19d9e0b6587b7c356/html), imported in commit `412115c12a70158ff269bd3633dbc241f6da06ad`. Its embedded date and signature identify June 14, 2017. A later repository commit date does not make this the latest WEB edition. Current publisher editions contain wording and punctuation changes; this correction deliberately retains the historical edition rather than silently replacing it.

All 1,505 files listed in the publisher's signed checksum manifest match. GnuPG 2.4.7 with its default policy accepted the historical DSA/SHA1 signature. The full signer fingerprint, `54D714D76956DA6673DC1EEA5F62009D93505F26`, matches the [editor's independently published key fingerprint](https://mljohnson.org/gpg.htm). This is historical signature evidence, not a claim that a legacy signature algorithm is a modern signing recommendation. The committed ZIP is a reproducibly repacked snapshot of those exact source files, **not** a recovered original publisher ZIP. Its digest and provenance are recorded as such.

The initial narrow comparison against the intermediate JSON omitted a source text class and was insufficient. The complete main-content audit found and corrected:

- **74 omitted text blocks**: 71 in Psalms and three in Habakkuk, mostly `Selah.` Psalm 9:16 includes `Meditation. Selah.` Four expressions occur inside their verses: Habakkuk 3:3 and 3:9, Psalm 55:19 and 57:3. Their original positions and punctuation are preserved.
- **143 omitted headings**: 138 descriptive/acrostic headings plus five Psalm book divisions. These are separate `headings` records with `beforeVerse`, including Psalm 119's section positions; no fabricated verse numbers are introduced.

Only the Psalms and Habakkuk book assets change. All 31,098 numbered verse identities remain the same. The [complete text correction record](../scripture/web-text-corrections.json) lists every changed verse.

The reader omits editorial footnotes/popups, 33 Song of Solomon speaker-identification labels, redundant book-title layout, navigation and noncanonical books. Five speaker labels occur midverse; they are excluded as editorial labels rather than moved to an incorrect verse boundary. The app's book navigation supplies book names. Therefore the claim is exact **numbered text plus the specified source headings**, not a reproduction of every publisher annotation or every book in the larger source archive.

The five empty WEB markers are Acts 8:37, 15:34 and 24:7; Luke 17:36; Romans 16:25. No text is borrowed from a different edition to fill them.

Publisher notices: [WEB dedication and name use](https://ebible.org/eng-web/copyright.htm), [FAQ](https://ebible.org/eng-web/webfaq.htm), and [signature verification instructions](https://ebible.org/certified/). The publisher describes WEB as public domain and asks that altered wording or punctuation not be identified as WEB. The app now identifies its historical edition in both English and Spanish.

## RV1909: independent HTML and USFX agreement

Source: [eBible's Reina-Valera 1909 listing](https://ebible.org/find/details.php?id=spaRV1909), [publisher notice](https://ebible.org/spaRV1909/copyright.htm), and the exact HTML/USFX archives listed in the source lock. The notice identifies Reina-Valera 1909 as public domain; its distinct metadata dates are source files dated August 10, 2015, HTML generated December 8, 2026, and notice dated December 13, 2013.

Both publisher serializations agree on all 31,102 verse markers: 31,084 contain Scripture and 18 are empty. The old regular expression read each final verse to the end of its HTML page, importing navigation and copyright text. The correction removes trailing metadata from **1,177 actual verses** and removes **12 footer-only rows**. Six other empty markers had already been omitted. No genuine Scripture wording or punctuation changes, and no source verse numbers are renumbered.

The former runtime cleanup still left 285 actual verses with numeric or multiword book-name fragments and 12 false verses, for 297 affected displayed rows. The converter now stops structurally before the footer. Runtime guessing/removal of Scripture text has been removed. All 31,084 corrected verses match independently parsed USFX, and USFX matches independently parsed publisher HTML. The [correction record](../scripture/rv1909-text-corrections.json) and source lock list the empty markers explicitly.

## Saved reader data

Headings are rendered outside numbered verse interactions. Notes, bookmarks, and legitimate verse references retain their identities. Restoring midverse words can move word-level token offsets, so the client aligns saved word marks against their saved text in the selected translation instead of blindly painting old offsets. Unmatched or ambiguous fallback ranges are not painted; stored records are preserved. No bulk data migration or deletion is performed. The next physical-device check must include existing word markings in the four affected midverse passages.

## Reproduction and build gates

Run from the repository root:

```bash
python3 scripts/test-web-conversion.py
python3 scripts/test-rv1909-conversion.py
python3 scripts/verify-scripture-editions.py
node scripts/verify-scripture-assets.mjs
node --test scripts/test-bible-provider-identity.mjs scripts/test-scripture-status.mjs scripts/test-scripture-headings.mjs scripts/test-scripture-mark-alignment.mjs
npm run build:web
node scripts/verify-scripture-assets.mjs dist/bible
```

All three source archives are checked against pinned SHA-256 and byte counts. Every run also checks all 1,505 WEB publisher-listed file hashes; historical signer authentication is separately recorded in the source lock. The independent verifier checks original source text, headings, verse/chapter identities, complete file sets and indexes. Deliberate removal of Selah, a misplaced heading, restored Spanish footer text, and a changed source-archive digest were all rejected; see [negative checks](../scripture/negative-checks-2026-12-09.json).

The version-2 asset baseline pins SHA-256 **and** Git blob identity, sizes, translation labels, all 134 files, and the source-lock digest. It is checked against source, built web assets, copied iOS resources and extracted signed-IPA resources in the locked workflow. It is never automatically refreshed by CI. A new source edition or asset change requires a reviewed comparison and explicit baseline update.

Source archives stay under tests and are not shipped by the app's Bible asset emitter. Neither a passing source comparison nor a successful web build is a signed native build or a new physical-device PASS.
