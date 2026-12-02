/*
 * Read-only catalog comparison: replay applied foundation + seed +
 * corrective migration in PGlite, then diff catalog shapes against a fresh
 * install of the reviewed file. Reports only; not part of the app build.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

let db = new PGlite();

async function setup() {
  await db.exec(`CREATE SCHEMA IF NOT EXISTS private`);
  await db.exec(`CREATE SCHEMA IF NOT EXISTS auth`);
  await db.exec(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
  await db.exec(`CREATE TABLE public.profiles (
    id uuid PRIMARY KEY,
    onboarding_completed boolean DEFAULT false
  )`);
  await db.exec(`DO $do$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN;
    END IF;
  END $do$`);
  await db.exec(`GRANT USAGE ON SCHEMA private TO public`);
  await db.exec(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS ' SELECT pg_catalog.current_setting(''app.test_uid'', true)::uuid '`);
}

const SHAPE_FN = `
  SELECT n.nspname AS schema, p.proname AS name,
    pg_get_function_identity_arguments(p.oid) AS args,
    pg_get_function_result(p.oid) AS result,
    p.prosecdef AS secdef,
    COALESCE((SELECT option_value FROM pg_options_to_table(p.proconfig) WHERE option_name = 'search_path'), '') AS search_path
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname LIKE '%onboarding_reminder%'
  ORDER BY 1, 2, 3`;

const SHAPE_TBL = `
  SELECT c.relname AS table_name, c.relrowsecurity AS rls,
    COALESCE(json_agg(x.col ORDER BY x.col) FILTER (WHERE x.col IS NOT NULL), '[]'::json) AS cols,
    COALESCE((SELECT json_agg(sub.con ORDER BY sub.con) FROM (
      SELECT pg_get_constraintdef(oid, true) AS con FROM pg_constraint WHERE conrelid = c.oid
    ) sub), '[]'::json) AS constraints
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN LATERAL (
    SELECT (a.attname || ':' || format_type(a.atttypid, a.atttypmod)
      || ':' || a.attnotnull::text
      || ':' || COALESCE(pg_get_expr(ad.adbin, ad.adrelid), '')) AS col, a.attnum AS pos
    FROM pg_attribute a
    LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  ) x ON true
  WHERE n.nspname = 'private' AND c.relkind = 'r' AND c.relname LIKE 'onboarding_reminder%'
  GROUP BY c.oid, c.relname, c.relrowsecurity
  ORDER BY 1`;

const SHAPE_IDX = `
  SELECT indexname, indexdef FROM pg_indexes
  WHERE schemaname = 'private' AND tablename LIKE 'onboarding_reminder%'
  ORDER BY 1, 2`;

const SHAPE_GR = `
  SELECT grantee, table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privs
  FROM information_schema.role_table_grants
  WHERE table_schema = 'private' AND table_name LIKE 'onboarding_reminder%'
  GROUP BY 1, 2 ORDER BY 1, 2`;

const SHAPE_FGR = `
  SELECT p.proname AS fname, pg_get_function_identity_arguments(p.oid) AS args,
    COALESCE(string_agg(g.grantee || ':' || g.privilege_type, ',' ORDER BY g.grantee, g.privilege_type), '') AS grants
  FROM pg_proc p
  LEFT JOIN aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) g ON true
  JOIN pg_roles r ON r.oid = g.grantee
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'onboarding_reminder%'
  GROUP BY p.oid, p.proname, p.oid
  ORDER BY 1, 2`;

async function catalogSnapshot() {
  return {
    fns: (await db.query(SHAPE_FN)).rows,
    tbls: (await db.query(SHAPE_TBL)).rows,
    idx: (await db.query(SHAPE_IDX)).rows,
    grants: (await db.query(SHAPE_GR)).rows,
    fgrants: (await db.query(SHAPE_FGR)).rows,
  };
}

async function main() {
  // Database A: applied foundation + seed + corrective migration.
  await setup();
  await db.exec(fs.readFileSync('supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql', 'utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261202072940_20261202090500_onboarding_reminder_rollout_seed.sql.sql', 'utf8'));
  await db.exec(fs.readFileSync('docs/onboarding-reminder-reconciliation.sql', 'utf8'));
  const a = await catalogSnapshot();

  // Database B: fresh install of the reviewed file.
  await db.close();
  db = new PGlite();
  await setup();
  await db.exec(fs.readFileSync('docs/onboarding-reminder-migration.sql', 'utf8'));
  const b = await catalogSnapshot();

  const norm = (rows) => JSON.stringify(rows, (k, v) => (typeof v === 'bigint' ? String(v) : v), 1);
  let ok = true;
  for (const key of ['fns', 'tbls', 'idx', 'grants', 'fgrants']) {
    const same = norm(a[key]) === norm(b[key]);
    if (!same) ok = false;
    console.log(`${same ? 'MATCH' : 'DIFF '}: ${key}`);
    if (!same) {
      const fa = a[key], fb = b[key];
      for (let i = 0; i < Math.max(fa.length, fb.length); i++) {
        if (JSON.stringify(fa[i]) !== JSON.stringify(fb[i])) {
          console.log(`  A[${i}]:`, JSON.stringify(fa[i]));
          console.log(`  B[${i}]:`, JSON.stringify(fb[i]));
        }
      }
    }
  }
  console.log(ok ? 'RESULT: ALL CATALOG SHAPES MATCH' : 'RESULT: DIFFERENCES REMAIN');
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => { console.error('FATAL:', e); process.exitCode = 1; });
