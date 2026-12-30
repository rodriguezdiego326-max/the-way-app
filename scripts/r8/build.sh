#!/bin/bash
set -euo pipefail
set +x
umask 077
export PYTHONDONTWRITEBYTECODE=1
test -z "${CM_TAG:-}${CM_PULL_REQUEST_NUMBER:-}${GITHUB_ACTIONS:-}${PYTHONOPTIMIZE:-}"
test "$CM_BRANCH" = codex/solapath-368-test11-owner-20261230
test "$CM_COMMIT" = "$(git rev-parse HEAD)"
test "$CM_COMMIT" = "$REVIEWED_COMMIT"
test "$CM_BUILD_DIR" = "$PWD"
test "$(git cat-file commit HEAD | sed -n '2p')" = "parent 389a5a6ee95f1ea072072c4158de5181fb5054fa"
test "$R8_ACTIVATION" = "owner-368-test11-one-25min"
test "$VITE_TEST11_SYNTHETIC" = 1
test "$VITE_ENCODER_GATEWAY_ENABLED" = false
test "$VITE_SUPABASE_URL" = https://fhvagufynjjkkrdmytef.supabase.co
test "$(printf %s "$VITE_SUPABASE_ANON_KEY" | shasum -a 256 | cut -d' ' -f1)" = c40b615460fd1977fb5af484693d5b6ded136a4cf790e474988aa068f8721228
test "$(xcrun --sdk iphoneos --show-sdk-version)" = 27.2
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test "$(grep -c 'CURRENT_PROJECT_VERSION = 368;' ios/App/App.xcodeproj/project.pbxproj)" = 2
test "$(grep -c 'MARKETING_VERSION = 0.3.1;' ios/App/App.xcodeproj/project.pbxproj)" = 2
git diff --quiet HEAD -- src plugins scripts ios/App/App.xcodeproj package.json package-lock.json
export R8_START="$(node -p 'Date.now()')"
echo "R8_START=$R8_START" >> "$CM_ENV"
node --test scripts/r8/delivery.test.mjs
node scripts/r8/upload.mjs preflight
(
  unset APP_STORE_CONNECT_PRIVATE_KEY APP_STORE_CONNECT_KEY_IDENTIFIER APP_STORE_CONNECT_ISSUER_ID
  npm ci --ignore-scripts --no-audit --no-fund
  ./node_modules/.bin/eslint src
  npm run typecheck
  npm run test:language
  node --test --test-concurrency=2 scripts/test-test11.mjs scripts/test-apple-sandbox.mjs scripts/test-membership-ui.mjs scripts/test-membership-status.mjs scripts/test-church-audio-pair.mjs scripts/test-church-stream-source.mjs scripts/test-custom-encoder-key-ui.mjs scripts/test-encoder-gateway-native-transport.mjs scripts/test-email-announcement-preview.mjs
  npm run build:web
  node scripts/test-encoder-gateway-csp.mjs dist/index.html
  ./node_modules/.bin/cap sync ios
  python3 -B scripts/r8/sign.py web
)
git diff --quiet HEAD -- scripts/r8 scripts/staging-apple-api-auth.mjs
node scripts/r8/upload.mjs preflight
unset APP_STORE_CONNECT_PRIVATE_KEY APP_STORE_CONNECT_KEY_IDENTIFIER APP_STORE_CONNECT_ISSUER_ID
private=$(mktemp -d)
trap 'rm -rf "$private"' EXIT
(cd ios/App && xcode-project use-profiles --custom-export-options='{"testFlightInternalTestingOnly":true,"destination":"export","manageAppVersionAndBuildNumber":false}')
python3 -B scripts/r8/sign.py options
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$private/derived" -archivePath "$private/App.xcarchive" ARCHS=arm64 archive
xcodebuild -quiet -exportArchive -archivePath "$private/App.xcarchive" -exportOptionsPlist "$HOME/export_options.plist" -exportPath "$private/ipa"
shopt -s nullglob
ipas=("$private/ipa/"*.ipa)
test "${#ipas[@]}" = 1
python3 -B scripts/r8/sign.py "${ipas[0]}"
