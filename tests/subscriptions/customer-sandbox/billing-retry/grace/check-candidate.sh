#!/usr/bin/env bash
# Run on the pinned candidate with its development dependencies, from the project root.
# No Apple credentials, native packaging, external calls or build triggers.
set -euo pipefail
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=3 \
  scripts/test-membership-status.mjs \
  tests/subscriptions/temporary-audio-recovery.test.mjs \
  tests/subscriptions/apple-sandbox-review-ui.test.mjs \
  tests/subscriptions/apple-server-adapter.test.mjs \
  tests/subscriptions/authenticated-subscription-api.test.mjs \
  tests/subscriptions/billing-grace-ledger.test.mjs \
  tests/subscriptions/billing-grace-policy.test.mjs \
  tests/subscriptions/ask-rehearsal.test.mjs \
  tests/subscriptions/ask-subscription-gate.test.mjs \
  tests/subscriptions/checkout-pause.test.mjs \
  tests/subscriptions/commercial-reader-policy.test.mjs \
  tests/subscriptions/hosted-sandbox.test.mjs \
  tests/subscriptions/sandbox-test-receiver.test.mjs \
  tests/subscriptions/checkout-rehearsal.test.mjs \
  tests/subscriptions/customer-sandbox-build.test.mjs \
  tests/subscriptions/customer-sandbox-lifecycle.test.mjs \
  tests/subscriptions/customer-sandbox-readback.test.mjs \
  tests/subscriptions/customer-sandbox.test.mjs \
  tests/subscriptions/customer-sandbox/billing-retry/billing-retry.test.mjs \
  tests/subscriptions/customer-sandbox/billing-retry/grace/grace.test.mjs \
  tests/subscriptions/customer-sandbox/billing-retry/grace/compare-phone-363.test.mjs \
  tests/subscriptions/customer-sandbox/billing-retry/recovery/recovery.test.mjs \
  tests/subscriptions/customer-sandbox/delivery/controller.test.mjs \
  tests/subscriptions/customer-sandbox/expired-recovery/recovery.test.mjs \
  tests/subscriptions/customer-sandbox/expiry-ui.test.mjs \
  tests/subscriptions/customer-sandbox/ios/audience.test.mjs \
  tests/subscriptions/customer-sandbox/ios/signing.test.mjs \
  tests/subscriptions/customer-sandbox/terminal-events.test.mjs \
  tests/subscriptions/entitlement-policy.test.mjs \
  tests/subscriptions/entitlement-refresh-planning.test.mjs \
  tests/subscriptions/entitlement-refresh-queue.test.mjs \
  tests/subscriptions/entitlement-refresh-worker.test.mjs \
  tests/subscriptions/entitlement-storage.test.mjs \
  tests/subscriptions/family-grace-lifecycle.test.mjs \
  tests/subscriptions/family-seats.test.mjs \
  tests/subscriptions/family-seat-ui.test.mjs \
  tests/subscriptions/feature-access-policy.test.mjs \
  tests/subscriptions/notification-inbox.test.mjs \
  tests/subscriptions/notification-policy.test.mjs \
  tests/subscriptions/production-notification-worker.test.mjs \
  tests/subscriptions/purchase-ownership-binding.test.mjs \
  tests/subscriptions/reconciliation-worker.test.mjs \
  tests/subscriptions/service-diagnostics.test.mjs \
  tests/subscriptions/release-host/ask-allowance-readiness.test.mjs \
  tests/subscriptions/release-host/ask-source-qualification.mjs \
  tests/subscriptions/release-host/ask-access-timeouts.mjs \
  tests/subscriptions/release-host/ask-rate-concurrency.mjs \
  tests/subscriptions/release-feature-access.test.mjs \
  tests/subscriptions/release-host/billing-alert-path.test.mjs \
  tests/subscriptions/release-host/read-billing-alert.test.mjs \
  tests/subscriptions/release-host/memory-retrieval.test.mjs \
  tests/subscriptions/release-host/staging-release-snapshot.test.mjs \
  tests/subscriptions/release-host/staging-family.test.mjs \
  tests/subscriptions/release-host-integration.test.mjs
node --import ./tests/subscriptions/offline-network-guard.mjs --test \
  scripts/test-apple-sandbox.mjs scripts/test-membership-ui.mjs scripts/test-customer-apple-release.mjs
python3 -B tests/subscriptions/customer-sandbox/ios/test_sign.py
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/recording-restart.test.mjs
