// Test driver for the unsigned staging simulator. No Apple calls or live project key.
// Retain the signed target's CSP and add a second, stricter policy before any script.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {buildWeb, inspectApp, inspectWeb} from './build-staging-ios.mjs';

const key = 'sb_publishable_invalid_simulator_fixture_only';
const localPolicy = '<meta http-equiv="Content-Security-Policy" content="connect-src \'self\'">';
const [mode, app] = process.argv.slice(2);

function checkOffline(root) {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('<head>' + localPolicy), 'Missing simulator network restriction');
  return inspectWeb(root, key);
}

assert.equal(process.env.GITHUB_REF_NAME, 'codex/ios-subscription-release-integration');
assert.ok(!process.env.SOLAPATH_STAGING_PUBLISHABLE_KEY && !process.env.CM_BUILD_ID);
if (mode === '--build') {
  await buildWeb(key);
  inspectWeb('dist', key);
  const entry = 'dist/index.html';
  writeFileSync(entry, readFileSync(entry, 'utf8').replace('<head>', '<head>' + localPolicy));
} else {
  assert.equal(mode, '--verify');
  assert.equal(checkOffline('ios/App/App/public'), checkOffline('dist'));
  if (app) {
    assert.equal(checkOffline(join(app, 'public')), inspectApp(app, key));
  }
}
console.log('Offline staging web SHA-256', checkOffline('dist'));
