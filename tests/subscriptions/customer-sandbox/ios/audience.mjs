// Regular SOLAPATH only. Never upload, assign, edit or print tester identities.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { makeToken } from '../../../../scripts/staging-apple-api-auth.mjs';

const app = '6803636196';
const bundle = 'com.rfgforge.solapath';
const owner = '5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const root = '/v1/apps/' + app;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const require = (ok, code) => { if (!ok) throw Error(code); };

export async function inventory(read) {
  async function list(path) {
    const r = await read(path);
    require(Array.isArray(r.data) && !r.links?.next, 'incomplete_inventory');
    return r.data;
  }
  const identity = (await read(root)).data;
  require(identity?.type === 'apps' && identity.id === app && identity.attributes.bundleId === bundle,
    'wrong_apple_app');
  const builds = await list('/v1/builds?filter[app]=' + app + '&filter[version]=356&limit=200');
  const uploads = await list(root + '/buildUploads?' + new URLSearchParams({
    'filter[cfBundleVersion]': '356', 'filter[cfBundleShortVersionString]': '0.3.1',
    'filter[platform]': 'IOS', limit: '10',
  }));
  require(!builds.length && !uploads.length, 'build_number_in_use');
  const groups = await list(root + '/betaGroups?limit=200');
  const automaticTesters = new Set();
  let automaticGroups = 0, manualOwnerGroups = 0;
  for (const g of groups) {
    require(g.type === 'betaGroups' && uuid.test(g.id), 'invalid_group');
    const a = g.attributes;
    require(typeof a.isInternalGroup === 'boolean', 'unknown_group_type');
    if (!a.isInternalGroup) continue;
    require(typeof a.hasAccessToAllBuilds === 'boolean', 'unknown_distribution');
    const testers = await list('/v1/betaGroups/' + g.id + '/betaTesters?limit=200');
    require(testers.every(t => t.type === 'betaTesters' && uuid.test(t.id)), 'invalid_tester');
    if (a.hasAccessToAllBuilds) {
      automaticGroups++;
      for (const tester of testers) automaticTesters.add(tester.id);
    } else if ((a.publicLinkEnabled === false || a.publicLinkEnabled == null) &&
      testers.length === 1 && createHash('sha256').update(testers[0].id).digest('hex') === owner) {
      manualOwnerGroups++;
    }
  }
  return { status: 'CUSTOMER_SANDBOX_INVENTORY', build: 356, automaticGroups,
    automaticTesters: automaticTesters.size, manualOwnerGroups, distribution: 'HOLD' };
}

async function read(path) {
  const r = await fetch('https://api.appstoreconnect.apple.com' + path, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + makeToken(process.env) },
  });
  require(r.ok, 'inventory_http_' + r.status);
  return r.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await inventory(read);
  writeFileSync('out/customer-sandbox/audience.json', JSON.stringify(result) + '\n', {flag:'wx'});
  console.log(JSON.stringify(result));
}
