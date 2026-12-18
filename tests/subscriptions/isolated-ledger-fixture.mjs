// In-memory SQL fixture only. The Auth shims provide foreign keys and synthetic
// identities. No Supabase session, hosted grants, or Apple evidence is generated.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {buildBootstrap} from '../../scripts/assemble-subscription-staging-bootstrap.mjs';

export const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const {sql, manifest} = buildBootstrap();

const modules = [
  'entitlement-storage', 'notification-inbox', 'reconciliation-commit', 'entitlement-refresh-planning',
  'entitlement-refresh-queue', 'billing-grace-ledger', 'purchase-ownership-binding', 'authenticated-subscription-api',
  'release-host/session', 'release-host/family-memberships', 'release-host/notification-worker-controls',
  'release-host/production-worker-rpc', 'release-host/usage-family-api', 'release-host/feature-adult-review',
];

// Mirror assemble-subscription-release-db.mjs in memory. Pin the original
// bootstrap and December 18 candidate separately. The December 9 deployment
// has its own earlier fingerprint in evidence/STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md.
const candidate = '-- SOLAPATH OFFLINE CANDIDATE ONLY; NOT A TRACKED MIGRATION.\n' +
  '-- Billing switches default OFF. Do not apply to a live database.\n' +
  modules.map(f => `\n-- BEGIN MODULE ${f}.sql\n${read(f + '.sql')}\n-- END MODULE ${f}.sql\n`).join('');
export const identity = {bootstrap: sha256(sql), candidate: sha256(candidate)};
assert.equal(identity.bootstrap,'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
assert.equal(identity.candidate,'5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce');

// Historical installation packets forbid *any* user trigger. Their replay
// must use the exact archived ledger. Never suppress current Family triggers.
let archived;
export function openDecember9Fixture() {
  if (!archived) {
    const zip = fileURLToPath(new URL('./evidence/SOLAPATH_Staging_Database_Qualification_2026-12-09.zip',import.meta.url));
    assert.equal(sha256(readFileSync(zip)),'c457f3bba2e628d9ff341c78e24b4050f2b7a79e9f054ea0270024e65f99de24');
    const bytes = execFileSync('python3',['-I','-c',`
from io import BytesIO
from zipfile import ZipFile
import sys
with ZipFile(sys.argv[1]) as package:
    with ZipFile(BytesIO(package.read("native-qualification/SOLAPATH_Contained_Staging_Qualification_e1ff87b.zip"))) as inner:
        sys.stdout.buffer.write(inner.read("candidate/candidate.sql"))
`,zip]);
    assert.equal(sha256(bytes),'d550644492cf86bfadc2c8235c1c9eaeb19b0d1143ed433bf6c46ac30e72465c');
    archived = bytes.toString('utf8');
  }
  return openLedger(archived);
}
export function openFixture() { return openLedger(candidate); }

async function openLedger(ledger) {
  const db = new PGlite({extensions: {pgcrypto}});
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema extensions; create extension pgcrypto with schema extensions;
      create schema auth;
      create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz);
      create table auth.sessions(id uuid primary key, user_id uuid references auth.users, not_after timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      grant usage on schema auth to authenticated;
      begin;
      ${sql}
      ${ledger}
      commit;
    `);
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
