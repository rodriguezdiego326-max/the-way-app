// Offline, deterministic assembly. No deployment, credentials or network access.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const inside = (parent, child) => {
  const part = relative(parent, child);
  return part === '' || (!part.startsWith('..') && !isAbsolute(part));
};
const candidateNames = [
  'authenticated-subscription-api', 'purchase-ownership-binding',
  'reconciliation-worker', 'entitlement-policy', 'billing-grace-policy',
  'apple-server-adapter', 'notification-policy',
];
const candidateConfiguration = "const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');";
const candidateEnvironmentReads = 9;

// Keep the release candidate source unchanged. Only the staged copy delegates
// its exact, reviewed environment reads to the immutable staging-only adapter.
export function transformStagingEntrypoint(input) {
  if (input.split(candidateConfiguration).length !== 2 ||
      (input.match(/Deno\.env\.get\(/g) ?? []).length !== candidateEnvironmentReads ||
      input.replaceAll('Deno.env.get(', '').includes('Deno.env') ||
      /\b(?:createStagingEnvironment|stagingEnvironment)\b/.test(input)) {
    throw new Error('staging_entrypoint_source_contract_changed');
  }
  const configured = input.replace(candidateConfiguration,
    'const stagingEnvironment=createStagingEnvironment(Deno.env);\n' + candidateConfiguration);
  return "import {createStagingEnvironment} from '../staging-lock.ts';\n" +
    configured.replaceAll('Deno.env.get(', 'stagingEnvironment.get(');
}

function sourceFile(path) {
  const absolute = resolve(root, path);
  if (!inside(root, absolute) || realpathSync(absolute) !== absolute || !lstatSync(absolute).isFile()) {
    throw new Error('source_must_be_regular_repository_file');
  }
  return readFileSync(absolute);
}

export function buildStagingHost() {
  const files = new Map();
  const sources = [];
  function add(source, target, convert = text => text) {
    const bytes = sourceFile(source);
    const content = Buffer.from(convert(bytes.toString('utf8')));
    sources.push({path: source, bytes: bytes.length, sha256: digest(bytes), output: target});
    files.set(target, content);
  }
  for (const name of candidateNames) {
    add('tests/subscriptions/' + name + '.ts', 'candidate/' + name + '.ts', input => {
      let text = input.replace(/from '\.\/([a-z-]+)'/g, "from './$1.ts'")
        .replace("from '@apple/app-store-server-library'", "from 'npm:@apple/app-store-server-library@3.1.0'")
        .replace("from '../../supabase/functions/apple-subscription-sandbox/appleRoot'", "from './appleRoot.ts'");
      if (name === 'apple-server-adapter') text = "import {Buffer} from 'node:buffer';\n" + text;
      return text;
    });
  }
  add('supabase/functions/apple-subscription-sandbox/appleRoot.ts', 'candidate/appleRoot.ts');
  for (const name of ['index.ts', 'deployment-gate.ts']) {
    add('tests/subscriptions/release-host/' + name, 'candidate/' + name,
      name === 'index.ts' ? transformStagingEntrypoint : text => text);
  }
  for (const name of ['index.ts', 'staging-lock.ts', 'deno.lock']) {
    add('tests/subscriptions/staging-host/' + name, name);
  }
  files.set('deno.json', Buffer.from(JSON.stringify({
    compilerOptions: {strict: true}, nodeModulesDir: 'auto',
    lock: {path: './deno.lock', frozen: true},
  }, null, 2) + '\n'));
  // Every relative dependency must be bundled. Ignore remote and built-in imports.
  for (const [path, content] of files) {
    if (!path.endsWith('.ts')) continue;
    for (const match of content.toString('utf8').matchAll(/(?:from\s*|import\s*\()(['"])(\.[^'"]+)\1/g)) {
      const target = relative(root, resolve(root, dirname(path), match[2]));
      if (!files.has(target)) throw new Error('unbundled_relative_dependency');
    }
  }
  const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const manifest = {
    schemaVersion: 1,
    artifact: 'subscription-staging-api',
    sourceCommitAtAssembly: gitHead,
    projectRef: 'axlfbhiedcrefyffmfvs',
    entrypoint: 'index.ts',
    verifyJwt: true,
    releaseControls: 'four literal false values in an immutable read-only staging environment adapter',
    stagingEntrypointTransform: {
      source: 'tests/subscriptions/release-host/index.ts',
      output: 'candidate/index.ts',
      kind: 'asserted_readonly_staging_environment_adapter',
      environmentReadReplacements: candidateEnvironmentReads,
      projectCheck: 'before service-client initialization, including direct candidate import',
      sourceSha256: sources.find(item => item.output === 'candidate/index.ts').sha256,
      outputSha256: digest(files.get('candidate/index.ts')),
      releaseCandidateSourceModified: false,
    },
    deployment: 'not performed by assembler',
    dependencies: {'@supabase/supabase-js': '2.57.4', '@apple/app-store-server-library': '3.1.0'},
    dependencyLock: {path: 'deno.lock', sha256: digest(files.get('deno.lock')), frozen: true},
    sources,
    files: [...files].map(([path, bytes]) => ({path, bytes: bytes.length, sha256: digest(bytes)})),
  };
  return {files, manifest};
}

export function assembleStagingHost(output) {
  if (typeof output !== 'string' || !isAbsolute(output)) throw new Error('absolute_external_output_required');
  const destination = resolve(output);
  if (inside(root, destination)) throw new Error('output_must_be_outside_repository');
  if (existsSync(destination)) throw new Error('output_must_not_exist');
  // Resolve all existing ancestors; never follow a symlink to a different target.
  let ancestor = dirname(destination);
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  if (realpathSync(ancestor) !== ancestor) throw new Error('output_ancestor_must_not_be_symlink');
  const result = buildStagingHost();
  mkdirSync(destination, {recursive: true, mode: 0o700});
  for (const [path, bytes] of result.files) {
    const target = resolve(destination, path);
    mkdirSync(dirname(target), {recursive: true, mode: 0o700});
    writeFileSync(target, bytes, {flag: 'wx', mode: 0o600});
  }
  writeFileSync(resolve(destination, 'manifest.json'), JSON.stringify(result.manifest, null, 2) + '\n', {flag: 'wx', mode: 0o600});
  return result.manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const manifest = assembleStagingHost(process.argv[2]);
    console.log(JSON.stringify({status: 'assembled_not_deployed', files: manifest.files.length, projectRef: manifest.projectRef}));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'staging_host_assembly_failed');
    process.exitCode = 1;
  }
}
