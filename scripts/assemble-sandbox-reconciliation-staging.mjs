import {copyFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const output = process.argv[2];
if (!output || process.argv.length !== 3) throw new Error('explicit_output_directory_required');
const target = resolve(output);
const source = fileURLToPath(new URL('../tests/subscriptions/', import.meta.url));
mkdirSync(target, {recursive: true});

for (const file of [
  'staging-sandbox-reconciliation/index.ts',
  'staging-sandbox-reconciliation/worker.ts',
  'staging-host/staging-lock.ts',
  'hosted-sandbox/APPLE-LICENSE.txt',
  'hosted-sandbox/appleRoot.ts',
  'hosted-sandbox/apple-verifier.mjs',
  'hosted-sandbox/jwt-compat.ts',
  'hosted-sandbox/crypto-compat.ts',
]) {
  copyFileSync(resolve(source, file), resolve(target, file.split('/').at(-1)));
}
