import {createHash} from 'node:crypto';

type ObjectValue = Record<string, unknown>;
type Dependencies = {
  isAuthorized: (hash: string) => Promise<boolean>;
  verifyNotification: (jws: string) => Promise<unknown>;
  verifyTransaction: (jws: string) => Promise<unknown>;
  commit: (proof: ObjectValue) => Promise<unknown>;
  now?: () => number;
};

const bundleId = 'com.rfgforge.solapath';
const appId = 6803636196;
const maxBodyBytes = 140000;
const object = (value: unknown): value is ObjectValue =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const jws = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 65536 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(value);
const id = (value: unknown): value is string => typeof value === 'string' && /^\d{1,30}$/.test(value);
const date = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const json = (status: number, result: unknown) => new Response(JSON.stringify(result), {
  status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
});

async function readBody(req: Request): Promise<unknown> {
  const length = req.headers.get('content-length');
  if (!req.body || (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes))) {
    throw new Error('body_size');
  }
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('body_size');
      }
      text += decoder.decode(value, {stream: true});
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

function checkedTransaction(value: unknown, now: number): ObjectValue | null {
  if (!object(value) || value.environment !== 'Sandbox' || value.bundleId !== bundleId
      || value.type !== 'Auto-Renewable Subscription' || value.inAppOwnershipType !== 'PURCHASED'
      || value.multiSeatInfo != null || value.revocationDate != null || value.isUpgraded === true
      || !id(value.originalTransactionId) || !id(value.transactionId)
      || typeof value.productId !== 'string'
      || !/^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/.test(value.productId)
      || !date(value.expiresDate) || value.expiresDate > now
      || !date(value.signedDate) || value.signedDate > now + 60000) return null;
  return value;
}

export function makeSandboxReconciliationHandler(deps: Dependencies) {
  return async (req: Request) => {
    if (req.method !== 'POST') return json(405, {status: 'method_not_allowed'});
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return json(415, {status: 'unsupported_media'});
    }

    let body: unknown;
    try { body = await readBody(req); } catch { return json(400, {status: 'invalid_body'}); }
    if (!object(body) || !jws(body.expiryNotification) || !jws(body.latestTransaction)) {
      return json(400, {status: 'invalid_body'});
    }
    const hash = createHash('sha256').update(body.expiryNotification).digest('hex');
    try {
      if (!await deps.isAuthorized(hash)) return json(401, {status: 'unknown_batch'});
    } catch { return json(503, {status: 'stage_unavailable'}); }

    const now = (deps.now ?? Date.now)();
    let notification: unknown;
    let embedded: ObjectValue | null;
    let latest: ObjectValue | null;
    try {
      notification = await deps.verifyNotification(body.expiryNotification);
      if (!object(notification) || notification.version !== '2.0' || notification.notificationType !== 'EXPIRED'
          || !uuid(notification.notificationUUID) || !date(notification.signedDate)
          || notification.signedDate > now + 60000 || !object(notification.data)
          || notification.data.environment !== 'Sandbox' || notification.data.bundleId !== bundleId
          || (notification.data.appAppleId != null && notification.data.appAppleId !== appId)
          || !jws(notification.data.signedTransactionInfo)) return json(400, {status: 'invalid_apple_proof'});
      embedded = checkedTransaction(await deps.verifyTransaction(notification.data.signedTransactionInfo), now);
      latest = checkedTransaction(await deps.verifyTransaction(body.latestTransaction), now);
    } catch { return json(400, {status: 'invalid_apple_proof'}); }

    if (!embedded || !latest ||
        !['originalTransactionId', 'transactionId', 'productId', 'expiresDate'].every(k => embedded[k] === latest[k])) {
      return json(409, {status: 'subscription_snapshot_mismatch'});
    }
    try {
      const result = await deps.commit({
        p_hash: hash, p_expiry_id: notification.notificationUUID, p_original: latest.originalTransactionId,
        p_transaction: latest.transactionId, p_product: latest.productId,
        p_expires: new Date(latest.expiresDate as number).toISOString(),
        p_signed: new Date(latest.signedDate as number).toISOString(),
      });
      if (!object(result) || !['completed', 'already_completed'].includes(String(result.status))
          || !Number.isInteger(result.processed) || result.entitlement !== 'expired') {
        return json(503, {status: 'commit_unconfirmed'});
      }
      return json(200, result);
    } catch { return json(503, {status: 'commit_unconfirmed'}); }
  };
}
