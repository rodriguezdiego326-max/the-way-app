import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync('supabase/functions/generate-sermon-insights/index.ts', 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const url = 'https://staging.invalid/functions/v1/generate-sermon-insights';
const generated = 'A generated example of a congregation reflecting on faith, neighborly care, and patience. '.repeat(3);
const fixtureResponse = {
  summary: 'Summary of a generated transcript.',
  mainPoints: [],
  scriptureReferences: [],
  applicationTakeaways: [],
  reflectionQuestions: ['What did you hear?', 'What stands out?', 'How could you reflect on it?'],
  limitations: [],
};

function result({ content = JSON.stringify(fixtureResponse), reason = 'stop', refusal } = {}) {
  return Response.json({
    model: 'gpt-6-luna',
    choices: [{ finish_reason: reason, message: { content, refusal } }],
  });
}

function setup(provider = () => result()) {
  let handler;
  const calls = [];
  const logs = [];
  const variables = {
    SUPABASE_URL: 'https://staging.invalid',
    SUPABASE_ANON_KEY: 'synthetic-publishable-key',
    OPENAI_API_KEY: 'synthetic-provider-key',
  };
  runInNewContext(outputText, {
    exports: {},
    Deno: { env: { get: name => variables[name] }, serve: execute => { handler = execute; } },
    Request,
    Response,
    TextDecoder,
    AbortSignal,
    console: {
      log: (...parts) => logs.push(parts.join(' ')),
      error: (...parts) => logs.push(parts.join(' ')),
    },
    require: name => {
      if (name === 'jsr:@supabase/functions-js/edge-runtime.d.ts') return {};
      assert.equal(name, 'npm:@supabase/supabase-js@2');
      return { createClient: () => ({
        auth: {
          getUser: async token => token === 'fixture-token'
            ? { data: { user: { id: 'fixture-owner' } } }
            : { error: { name: 'AuthError' } },
        },
      }) };
    },
    fetch: async (destination, options) => {
      assert.equal(destination, 'https://api.openai.com/v1/chat/completions');
      calls.push({ body: JSON.parse(options.body), redirect: options.redirect });
      return provider();
    },
  });
  return { handler, calls, logs };
}

function request(body, headers = {}) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: 'Bearer fixture-token', 'content-type': 'application/json', ...headers },
    body,
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  });
}
const payload = (transcript = generated, responseLanguage = 'English') =>
  JSON.stringify({ transcript, responseLanguage });

test('rejects missing or invalid sessions and malformed transcripts without reaching the provider', async () => {
  const { handler, calls } = setup();
  for (const authorization of ['', 'Bearer invalid-token']) {
    assert.equal((await handler(request(payload(), { authorization }))).status, 401);
  }
  for (const invalid of ['{', payload('short'), payload(generated, 'French')]) {
    assert.equal((await handler(request(invalid))).status, 400);
  }
  assert.equal(calls.length, 0);
});

test('valid results opt out of provider storage and HTTP caching in both app languages', async () => {
  const { handler, calls, logs } = setup();
  for (const language of ['English', 'Spanish']) {
    const response = await handler(request(payload(generated, language)));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).insights.summary, fixtureResponse.summary);
    const { body, redirect } = calls.at(-1);
    assert.equal(body.store, false);
    assert.equal(body.model, 'gpt-6-luna');
    assert.equal(body.response_format.json_schema.strict, true);
    assert.ok(body.messages[1].content.includes('Response language: ' + language));
    assert.equal(redirect, 'error');
  }
  assert.ok(logs.every(line => !line.includes(generated) && !line.includes(fixtureResponse.summary)));
});

test('accepts the maximum escaped transcript and metadata supported by the client', async () => {
  const { handler, calls } = setup();
  const escaped = '\\u00e9';
  const metadata = escaped.repeat(200);
  const body = `{"transcript":"${escaped.repeat(150000)}","responseLanguage":"Spanish","title":"${metadata}","preacher":"${metadata}","serviceName":"${metadata}"}`;
  const response = await handler(request(body));
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
});

test('bounds declared and streamed bodies before dispatch and cancels an oversized stream', async () => {
  const { handler, calls } = setup();
  const early = await handler(request(payload(), { 'content-length': '1000000' }));
  assert.equal(early.status, 413);
  let canceled = false;
  const chunk = new Uint8Array(512_000);
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(chunk); controller.enqueue(chunk); },
    cancel() { canceled = true; },
  });
  const result = await handler(request(stream));
  assert.equal(result.status, 413);
  assert.equal((await result.json()).error, 'request_too_large');
  assert.equal(canceled, true);
  assert.equal(calls.length, 0);
});

test('rejects incomplete, refused, malformed and failed provider responses', async () => {
  const responders = [
    () => result({ reason: 'length' }),
    () => result({ reason: 'content_filter' }),
    () => result({ refusal: 'fixture refusal' }),
    () => result({ content: '{}' }),
    () => Response.json({ error: 'upstream details' }, { status: 429 }),
  ];
  for (const simulate of responders) {
    const { handler, calls } = setup(simulate);
    const response = await handler(request(payload()));
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: 'provider_error' });
    assert.equal(calls.length, 1);
  }
});

test('returns a bounded error without logging transport exception contents', async () => {
  const privateDetail = 'synthetic sensitive canary';
  const { handler, logs, calls } = setup(() => { throw new Error(privateDetail); });
  const response = await handler(request(payload()));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'provider_unavailable' });
  assert.equal(calls.length, 1);
  assert.ok(logs.every(line => !line.includes(privateDetail)));
});
