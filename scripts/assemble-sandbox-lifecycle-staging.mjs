import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const output = process.argv[2];
if (!output || process.argv.length !== 3) throw new Error('explicit_output_directory_required');
const target = resolve(output);
const source = fileURLToPath(new URL('../tests/subscriptions/', import.meta.url));
mkdirSync(target, {recursive: true});

for (const path of [
  'staging-sandbox-lifecycle/index.ts',
  'staging-host/staging-lock.ts',
  'hosted-sandbox/APPLE-LICENSE.txt',
  'hosted-sandbox/appleRoot.ts',
  'hosted-sandbox/apple-verifier.mjs',
  'hosted-sandbox/crypto-compat.ts',
  'hosted-sandbox/jwt-compat.ts',
  'notification-policy.ts',
]) {
  copyFileSync(resolve(source, path), resolve(target, path.split('/').at(-1)));
}

const handler = readFileSync(resolve(source, 'production-notification-http.ts'), 'utf8');
writeFileSync(resolve(target, 'production-notification-http.ts'),
  handler.replace("from './notification-policy'", "from './notification-policy.ts'"));
