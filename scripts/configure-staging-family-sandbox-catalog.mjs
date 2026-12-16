import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { APP, GROUP, checkAudience } from '../tests/sermon-normal-app-delivery/owner.mjs';
import { makeToken } from './staging-apple-api-auth.mjs';

const appPath = '/v1/apps/' + APP;
const productId = 'com.rfgforge.solapath.staging.family.monthly';
const displayName = 'Family Monthly (Staging)';
const groupName = 'SOLAPATH Staging Membership';
const locale = 'en-US';
const description = 'Family access for the SOLAPATH Staging Sandbox test.';
const price = 9.99;
const territory = 'USA';
let step = 'staging_owner_scope';
const item = (type, id) => ({ type, id });
const relationship = (type, id) => ({ data: item(type, id) });
const knownId = value => {
  assert(typeof value === 'string' && /^[a-z0-9+/_=-]{1,240}$/i.test(value), 'invalid_resource_id');
  return encodeURIComponent(value);
};
const record = (status, detail = {}) => console.log(JSON.stringify({ status, step, ...detail }));

async function request(path, data) {
  const method = data ? 'POST' : 'GET';
  const result = await fetch('https://api.appstoreconnect.apple.com' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(18000),
    headers: { Authorization: 'Bearer ' + makeToken(process.env), Accept: 'application/json', 'Content-Type': 'application/json' },
    body: data && JSON.stringify({ data }),
  });
  const body = await result.text();
  assert(Buffer.byteLength(body) < 3 * 1024 * 1024, 'oversize_apple_response');
  let json;
  try { json = JSON.parse(body); } catch { throw Error('invalid_apple_response_' + result.status); }
  if (!result.ok) {
    const codes = (Array.isArray(json.errors) ? json.errors : []).map(e => e.code)
      .filter(c => typeof c === 'string' && /^[a-z0-9_.-]{1,100}$/i.test(c));
    const pointers = (Array.isArray(json.errors) ? json.errors : []).map(e => e.source?.pointer)
      .filter(c => typeof c === 'string' && /^[a-z0-9_/-]{1,150}$/i.test(c));
    record('STAGING_CATALOG_APPLE_ERROR', { http: result.status, codes, pointers });
    throw Error('apple_http_' + result.status);
  }
  return json;
}

async function collection(path) {
  const result = await request(path);
  assert(Array.isArray(result.data) && !result.links?.next, 'incomplete_apple_readback');
  return result.data;
}

async function create(type, attributes, relationships, endpoint = '/v1/' + type) {
  const { data } = await request(endpoint, { type, attributes, relationships });
  knownId(data?.id);
  assert.equal(data.type, type);
  return data;
}

async function main() {
  const [app, groups, testers] = await Promise.all([
    request(appPath), collection(appPath + '/betaGroups?limit=200'),
    collection('/v1/betaGroups/' + GROUP + '/betaTesters?limit=200'),
  ]);
  const audience = checkAudience(app.data, groups, testers);
  assert(!app.data.attributes.subscriptionStatusUrl, 'unexpected_production_notifications');
  step = 'subscription_group';
  const groupPath = appPath + '/subscriptionGroups?limit=200';
  const existingGroups = await collection(groupPath);
  assert(existingGroups.length <= 1 && existingGroups.every(g => g.attributes?.referenceName === groupName),
    'unexpected_staging_groups');
  const group = existingGroups[0] ?? await create('subscriptionGroups', { referenceName: groupName }, {
    app: relationship('apps', APP),
  });
  const groupId = knownId(group.id);
  record('STAGING_CATALOG_STEP_VERIFIED', { existing: existingGroups.length === 1, groupId: group.id });
  step = 'monthly_subscription';
  const subsPath = '/v1/subscriptionGroups/' + groupId + '/subscriptions?limit=200';
  const products = await collection(subsPath);
  assert(products.length <= 1 && products.every(s => s.attributes?.productId === productId), 'unexpected_staging_products');
  const sub = products[0] ?? await create('subscriptions', {
    name: displayName, productId, subscriptionPeriod: 'ONE_MONTH', groupLevel: 1, familySharable: false,
  }, { group: relationship('subscriptionGroups', group.id) });
  const id = knownId(sub.id);
  const subPath = '/v1/subscriptions/' + id;
  assert.equal(sub.attributes.productId, productId);
  assert.equal(sub.attributes.subscriptionPeriod, 'ONE_MONTH');
  assert.equal(sub.attributes.familySharable, false);
  record('STAGING_CATALOG_STEP_VERIFIED', { existing: products.length === 1, productId, subscriptionId: sub.id });

  step = 'group_localization';
  const localGroups = await collection('/v1/subscriptionGroups/' + groupId + '/subscriptionGroupLocalizations?limit=50');
  assert(localGroups.length <= 1 && localGroups.every(g => g.attributes?.locale === locale &&
    g.attributes?.name === groupName), 'unexpected_group_localization');
  if (!localGroups.length) await create('subscriptionGroupLocalizations', { locale, name: groupName }, {
    subscriptionGroup: relationship('subscriptionGroups', group.id),
  });
  record('STAGING_CATALOG_STEP_VERIFIED');

  step = 'product_localization';
  const localProducts = await collection(subPath + '/subscriptionLocalizations?limit=50');
  assert(localProducts.length <= 1 && localProducts.every(p => p.attributes?.locale === locale &&
    p.attributes?.name === displayName), 'unexpected_product_localization');
  if (!localProducts.length) await create('subscriptionLocalizations', { locale, name: displayName, description }, {
    subscription: relationship('subscriptions', sub.id),
  });
  record('STAGING_CATALOG_STEP_VERIFIED');

  step = 'availability';
  const plansPath = subPath + '/planAvailabilities?limit=50';
  const planRows = await collection(plansPath);
  assert(planRows.length <= 1 && planRows.every(p => p.attributes?.planType === 'UPFRONT' &&
    p.attributes?.availableInNewTerritories === false), 'unexpected_plan_availability');
  const plan = planRows[0] ?? await create('subscriptionPlanAvailabilities', {
    planType: 'UPFRONT', availableInNewTerritories: false,
  }, {
    subscription: relationship('subscriptions', sub.id),
    availableTerritories: { data: [item('territories', territory)] },
  });
  const available = await collection('/v1/subscriptionPlanAvailabilities/' + knownId(plan.id) + '/availableTerritories?limit=200');
  assert.deepEqual(available.map(t => t.id), [territory], 'unexpected_available_territories');
  record('STAGING_CATALOG_STEP_VERIFIED', { territory });

  step = 'initial_price';
  const qs = new URLSearchParams({
    'filter[territory]': territory, include: 'territory', limit: '200',
  });
  const amountPage = await request(subPath + '/pricePoints?' + qs);
  assert(Array.isArray(amountPage.data), 'unexpected_price_catalog');
  const matching = amountPage.data.filter(p => p.type === 'subscriptionPricePoints' &&
    Number(p.attributes?.customerPrice) === price && p.relationships?.territory?.data?.id === territory);
  assert.equal(matching.length, 1, 'unexpected_staging_price_point');
  const point = matching[0];
  const priceQuery = new URLSearchParams({'filter[territory]': territory, include: 'subscriptionPricePoint', limit: '200'});
  async function readPrices() {
    return collection(subPath + '/prices?' + priceQuery);
  }
  const prices = await readPrices();
  const isExpected = p => p.relationships?.subscriptionPricePoint?.data?.id === point.id;
  assert(prices.length <= 1 && prices.every(isExpected), 'unexpected_existing_staging_price');
  if (!prices.length) await create('subscriptionPrices', { preserveCurrentPrice: false, planType: 'UPFRONT' }, {
    subscription: relationship('subscriptions', sub.id),
    subscriptionPricePoint: relationship('subscriptionPricePoints', point.id),
  });
  let verified = false;
  for (let index = 0; index < 3; index++) {
    if ((await readPrices()).some(isExpected)) { verified = true; break; }
    await wait(1500);
  }
  assert(verified, 'initial_price_unverified');
  const readback = await request(subPath);
  assert.equal(readback.data?.id, sub.id);
  assert.equal(readback.data?.attributes?.productId, productId);
  record('STAGING_FAMILY_MONTHLY_CATALOG_READY', {
    appId: audience.appId, testerCount: audience.testerCount,
    groupId: group.id, subscriptionId: sub.id, productId,
    priceUSD: price, territory, state: readback.data.attributes.state,
  });
}

main().catch(error => {
  record('STAGING_FAMILY_MONTHLY_CATALOG_STOPPED', {
    reason: /^[a-z0-9_]+$/.test(error.message ?? '') ? error.message : 'assertion_or_transport_failed',
  });
  process.exitCode = 1;
});
