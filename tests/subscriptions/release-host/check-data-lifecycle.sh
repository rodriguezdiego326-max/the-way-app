#!/usr/bin/env bash
# Repository root, locked npm dependencies, Python 3. No hosted credentials.
set -euo pipefail
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=3 \
 tests/subscriptions/*export*.test.mjs \
 tests/subscriptions/deletion-{extension,family-cascade,handler-db,live-translation-blocker,session-guard}.test.mjs \
 tests/subscriptions/{delete-account-edge,deletion-recovery-ui,full-deletion-rpc}.test.mjs \
 tests/subscriptions/release-host/{extended-export,privacy-write-readiness,memory-pages,ask-start,ask-history-ui,signed-out-help,interrupted-ask-help,subscription-help-fragment}.test.mjs \
 tests/subscriptions/release-host/current-family{,-export}.test.mjs \
 tests/subscriptions/ledger-{generation,recovery}.test.mjs \
 tests/subscriptions/staging-deletion/{guardrails,households}.test.mjs \
 tests/subscriptions/launch-readiness/{public-definer-boundary,staging-callable}.test.mjs
