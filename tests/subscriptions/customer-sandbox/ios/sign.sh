#!/bin/bash
set -euo pipefail
set +x
umask 077
cd "$(git rev-parse --show-toplevel)"
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}${GITHUB_ACTIONS:-}${PYTHONOPTIMIZE:-}"
test "$CM_BRANCH" = codex/customer-358-owner-upload
test "$CM_COMMIT" = "$(git rev-parse HEAD)"
test "$REVIEWED_COMMIT" = "$CM_COMMIT"
test "$CM_BUILD_DIR" = "$PWD"
test "$(git cat-file commit HEAD | sed -n '2p')" = "parent 5839f616dcf6bd429597405260d41a340511e1db"
test "$(git rev-parse HEAD:capacitor.config.ts)" = 11f882bc41fbbae22bb46cece0e27abe70057d29
test "$(git rev-parse HEAD:ios)" = d7b92b2a4c633167953d484754c37df16b825856
test "$(git rev-parse HEAD:package-lock.json)" = 422d2ec012ff9c2d134ca7f240f042d16b4f73d9
test "$(git rev-parse HEAD:package.json)" = c494fe3fca29bfa3b77a4aa6778573a45d1b13eb
test "$(git rev-parse HEAD:plugins)" = 455eee4ed7bc8adafa86fbc1c736117e92cfb54e
test "$(git rev-parse HEAD:scripts)" = a1993fbbc15d826dd6096455e286368e247ce3b9
test "$(git rev-parse HEAD:src)" = 010e087b81824c9b4ebb8f4ecbe4168a71956223
test "$(git rev-parse HEAD:vite.customer-sandbox.config.ts)" = d618a14e036a143cce1ef09b5e854d26e63a11d3
git diff --quiet HEAD
bash tests/sermon-app-native/verify-sdk27-toolchain.sh
dir=tests/subscriptions/customer-sandbox/ios
mkdir -p out/customer-sandbox
python3 -B "$dir/test_sign.py"
node "$dir/audience.mjs"
unset APP_STORE_CONNECT_PRIVATE_KEY APP_STORE_CONNECT_KEY_IDENTIFIER APP_STORE_CONNECT_ISSUER_ID
npm ci --ignore-scripts --no-audit --no-fund
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=2 scripts/test-apple-sandbox.mjs scripts/test-membership-ui.mjs tests/subscriptions/customer-sandbox*.test.mjs "$dir/audience.test.mjs" "$dir/signing.test.mjs" "$dir/../delivery/delivery.test.mjs"
bash "$dir/prepare.sh"
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
(cd ios/App && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 -B "$dir/sign.py" options
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$private/derived" -archivePath "$private/App.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/App.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 -B "$dir/sign.py" "${ipas[0]}"
