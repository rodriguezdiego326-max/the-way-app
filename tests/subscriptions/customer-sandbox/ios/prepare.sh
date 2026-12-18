#!/bin/bash
# Run in a fresh checkout. Never run the default web build or cap:sync script.
set -euo pipefail
set +x
test ! -e dist
test ! -e dist-customer-sandbox
export VITE_CUSTOMER_FAMILY_TEST=361
export VITE_SUPABASE_URL=https://axlfbhiedcrefyffmfvs.supabase.co
VITE_CUSTOMER_SANDBOX_PUBLIC_KEY=$(node --input-type=module -e "import {STAGING_PUBLISHABLE_KEY as key} from './scripts/run-staging-expired-token-ci.mjs';if(!/^sb_publishable_[a-zA-Z0-9_-]{16,}$/.test(key))throw Error('invalid public configuration');process.stdout.write(key)")
export VITE_CUSTOMER_SANDBOX_PUBLIC_KEY
node_modules/.bin/vite build --config vite.customer-sandbox.config.ts --mode customer-sandbox
mv dist-customer-sandbox dist
python3 -B tests/subscriptions/customer-sandbox/ios/verify.py prepare
node_modules/.bin/cap sync ios
python3 -B tests/subscriptions/customer-sandbox/ios/verify.py synced
