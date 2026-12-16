import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import { ACTOR, FIXTURES, ORIGIN, STAGING_OPENAI_SECRET, TITLE, stagingBundle } from './hosted/staging-insights-bundle.mjs';

const source = readFileSync('supabase/functions/generate-sermon-insights/index.ts', 'utf8');
const originalSql = readFileSync(new URL('./hosted/staging-insights-guard.sql', import.meta.url), 'utf8');
const replacementSql = readFileSync(new URL('./hosted/staging-insights-replacement-guard.sql', import.meta.url), 'utf8');

test('staging SQL reserves one attempt per language and rejects ordinary users and expiry', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid, email text);
      insert into auth.users values ('${ACTOR}', 'solapath-qualification-v2-a17-a@example.invalid');
    `);
    await db.exec(originalSql);
    await assert.rejects(db.exec(replacementSql), /Original staging window must be closed/);
    await db.exec("update insights_staging_guard.sample_slots set closes_at=now()-interval '1 second'");
    await db.exec(replacementSql);
    const claim = async language => (await db.query(
      'select public.claim_staging_insights_replacement_sample($1) as claimed', [language],
    )).rows[0].claimed;
    for (const role of ['anon', 'authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(claim('English'), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal(await claim('English'), false);
    await db.exec('reset role');
    await db.exec("update insights_staging_guard.replacement_sample_slots set closes_at=now()+interval '10 minutes'");
    await db.exec('set role service_role');
    assert.equal(await claim('English'), true);
    assert.equal((await db.query("select public.claim_staging_insights_sample('English') as claimed")).rows[0].claimed, false);
    assert.equal(await claim('English'), false);
    assert.equal(await claim('French'), false);
    await db.exec('reset role');
    await db.exec("update insights_staging_guard.replacement_sample_slots set closes_at=now()-interval '1 second' where language='Spanish'");
    await db.exec('set role service_role');
    assert.equal(await claim('Spanish'), false);
  } finally {
    await db.close();
  }
});

test('the exact staging bundle rejects other projects, accounts and inputs and cannot retry a spent slot', async () => {
  assert.throws(() => stagingBundle(source + '\n'), /exact qualified/);
  const bundle = stagingBundle(source);
  assert.ok(bundle.includes(`Deno.env.get("${STAGING_OPENAI_SECRET}")`));
  assert.doesNotMatch(bundle, /Deno\.env\.get\("(?:A17_OPENAI_API_KEY|OPENAI_API_KEY)"\)/);
  const result = ts.transpileModule(bundle, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.deepEqual(result.diagnostics, []);
  let handler;
  let project = ORIGIN;
  let failed = false;
  let providerConfigured = false;
  const used = new Set();
  const dispatched = [];
  runInNewContext(result.outputText, {
    exports: {}, Request, Response, AbortSignal, TextDecoder, TextEncoder,
    Deno: { serve: value => { handler = value; }, env: {
      get: name => name === 'SUPABASE_URL' ? project
        : name === STAGING_OPENAI_SECRET && !providerConfigured ? undefined : 'synthetic-key',
    } },
    console: { error() {}, log() {} },
    require: name => {
      if (name.startsWith('jsr:')) return {};
      return { createClient: () => ({
        auth: { getUser: async token => token ? { data: { user: { id: token === 'owner' ? ACTOR : 'peer' } } } : { error: true } },
        rpc: async (rpc, { sample_language: language }) => {
          assert.equal(rpc, 'claim_staging_insights_replacement_sample');
          if (used.has(language)) return { data: false };
          used.add(language);
          return { data: true };
        },
      }) };
    },
    fetch: async (target, options) => {
      assert.equal(target, 'https://api.openai.com/v1/chat/completions');
      const input = JSON.parse(options.body);
      assert.ok(new TextEncoder().encode(options.body).length <= 10000);
      assert.equal(options.redirect, 'error');
      assert.equal(input.max_completion_tokens, 2000);
      assert.equal(input.model, 'gpt-6-luna');
      assert.equal(input.service_tier, 'default');
      assert.equal(input.store, false);
      dispatched.push(input);
      if (failed) throw new Error('ambiguous provider response');
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        summary: 'Generated result.', mainPoints: [], scriptureReferences: [], applicationTakeaways: [],
        reflectionQuestions: ['First?', 'Second?', 'Third?'], limitations: [],
      }) } }] });
    },
  });
  const request = (responseLanguage, owner = 'owner', body = {}) => handler(new Request(ORIGIN, {
    method: 'POST',
    headers: { Authorization: owner ? `Bearer ${owner}` : '' },
    body: JSON.stringify({ transcript: FIXTURES[responseLanguage], responseLanguage, title: TITLE, ...body }),
  }));
  project = 'https://wrong-project.invalid';
  assert.equal((await request('English')).status, 503);
  project = ORIGIN;
  assert.equal((await request('English', null)).status, 401);
  assert.equal((await request('English', 'peer')).status, 403);
  assert.equal((await request('English', 'owner', { title: 'Different title' })).status, 400);
  assert.equal((await request('English')).status, 503);
  assert.equal(dispatched.length, 0);
  assert.equal(used.size, 0);
  providerConfigured = true;
  const attempts = await Promise.all([request('English'), request('English')]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  failed = true;
  assert.equal((await request('Spanish')).status, 502);
  assert.equal((await request('Spanish')).status, 409);
  assert.equal(dispatched.length, 2);
});
