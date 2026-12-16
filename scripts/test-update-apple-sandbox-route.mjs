import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appId, appleErrorMetadata, previousSandbox, stagingSandbox, updateSandboxRoute} from './update-apple-sandbox-route.mjs';

const app = (sandbox = previousSandbox, attributes = {}, id = appId) => ({data: {
  id, type: 'apps', attributes: {
    bundleId: 'com.rfgforge.solapath', name: 'SOLAPATH', subscriptionStatusUrlForSandbox: sandbox,
    subscriptionStatusUrlVersionForSandbox: 'V2', subscriptionStatusUrl: 'https://example.invalid/production',
    subscriptionStatusUrlVersion: 'V2', ...attributes,
  },
}});

test('patches only the reviewed sandbox URL and verifies the Apple readback', async () => {
  const calls = [];
  const result = await updateSandboxRoute(async (method, body) => {
    calls.push({method, body});
    return app(calls.length === 1 ? previousSandbox : stagingSandbox);
  });
  assert.deepEqual(calls, [
    {method: 'GET', body: undefined},
    {method: 'PATCH', body: {data: {id: appId, type: 'apps', attributes: {
      subscriptionStatusUrlForSandbox: stagingSandbox, subscriptionStatusUrlVersionForSandbox: 'V2',
    }}}},
    {method: 'GET', body: undefined},
  ]);
  assert.deepEqual(result, {changed: true, confirmed: true});
});

test('stops before writing for a different app, version, or current destination', async () => {
  for (const data of [
    app(previousSandbox, {}, '6845691284'),
    app(previousSandbox, {subscriptionStatusUrlVersionForSandbox: 'V1'}),
    app('https://example.invalid/other-sandbox'),
  ]) {
    const calls = [];
    await assert.rejects(updateSandboxRoute(async method => {
      calls.push(method);
      return data;
    }), /unexpected_/);
    assert.deepEqual(calls, ['GET']);
  }
});

test('recognizes an already configured destination without repeating the write', async () => {
  const result = await updateSandboxRoute(async method => {
    assert.equal(method, 'GET');
    return app(stagingSandbox);
  });
  assert.deepEqual(result, {changed: false, confirmed: true});
});

test('checks an uncertain write once and fails on unexpected production drift', async () => {
  let calls = 0;
  const result = await updateSandboxRoute(async method => {
    calls++;
    if (method === 'PATCH') throw Error('timeout');
    return app(calls === 1 ? previousSandbox : stagingSandbox);
  });
  assert.equal(result.confirmed, true);
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(updateSandboxRoute(async method => {
    calls++;
    if (method === 'PATCH') return null;
    return calls === 1 ? app() : app(stagingSandbox, {subscriptionStatusUrl: null});
  }), /production_setting_changed_during_readback/);
});

test('only logs a bounded Apple error code and the relevant sandbox field', () => {
  const appleCode = 'ENTITY_ERROR.ATTRIBUTE.REQUIRED';
  const applePointer = '/data/attributes/subscriptionStatusUrlVersionForSandbox';
  assert.deepEqual(appleErrorMetadata({errors: [{
    code: appleCode, source: {pointer: applePointer}, detail: 'Private error text',
  }]}), {appleCode, applePointer});
  assert.deepEqual(appleErrorMetadata({errors: [{code: 'unknown', source: {pointer: '/data/private'}}]}), {});
  assert.deepEqual(appleErrorMetadata(null), {});
});
