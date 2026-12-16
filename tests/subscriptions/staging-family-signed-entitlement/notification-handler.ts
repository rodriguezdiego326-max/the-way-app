type ObjectValue = Record<string, unknown>;
type StoredEvent = {
  p_id: string;
  p_hash: string;
  p_type: string;
  p_signed: string;
  p_account: string | null;
  p_original: string | null;
  p_transaction: string | null;
  p_expires: string | null;
  p_revoked: string | null;
};
type Dependencies = {
  verifyNotification: (input: string) => Promise<unknown>;
  verifyTransaction: (input: string) => Promise<unknown>;
  hash: (input: string) => string;
  record: (event: StoredEvent) => Promise<string>;
  now?: () => number;
};

const bundle = 'com.rfgforge.solapath.staging';
const appleId = 6845691284;
const product = 'com.rfgforge.solapath.staging.family.monthly';
const account = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const limit = 67584;
const related = new Set([
  'SUBSCRIBED', 'DID_RENEW', 'DID_CHANGE_RENEWAL_STATUS', 'DID_CHANGE_RENEWAL_PREF',
  'DID_FAIL_TO_RENEW', 'EXPIRED', 'GRACE_PERIOD_EXPIRED', 'REFUND', 'REFUND_REVERSED', 'REVOKE',
]);
const object = (value: unknown): value is ObjectValue =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const signed = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 65536 && /^[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(value);
const transactionId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{1,30}$/.test(value);
const timestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
const iso = (value: number) => new Date(value).toISOString();
const reply = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

async function read(req: Request): Promise<unknown> {
  const length = req.headers.get('content-length');
  if (!req.body || (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) throw Error('bad_body');
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let output = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw Error('bad_body');
      }
      output += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(output + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

export function makeStagingFamilySandboxReceiver(deps: Dependencies) {
  return async (req: Request) => {
    if (req.method !== 'POST') return reply(405);
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415);
    let body;
    try { body = await read(req); } catch { return reply(400); }
    if (!object(body) || !signed(body.signedPayload)) return reply(400);
    const now = (deps.now ?? Date.now)();
    let info;
    try { info = await deps.verifyNotification(body.signedPayload); } catch { return reply(503); }
    if (!object(info) || info.version !== '2.0' || typeof info.notificationUUID !== 'string' ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(info.notificationUUID) ||
        typeof info.notificationType !== 'string' || !timestamp(info.signedDate) || info.signedDate > now + 60000 ||
        !object(info.data) || info.data.bundleId !== bundle || info.data.environment !== 'Sandbox' ||
        (info.data.appAppleId != null && info.data.appAppleId !== appleId)) return reply(400);

    const event: StoredEvent = {
      p_id: info.notificationUUID.toLowerCase(), p_hash: deps.hash(body.signedPayload),
      p_type: info.notificationType, p_signed: iso(info.signedDate), p_account: null,
      p_original: null, p_transaction: null, p_expires: null, p_revoked: null,
    };
    if (info.notificationType !== 'TEST') {
      if (!related.has(info.notificationType)) return reply(200);
      if (!signed(info.data.signedTransactionInfo)) return reply(400);
      let tx;
      try { tx = await deps.verifyTransaction(info.data.signedTransactionInfo); } catch { return reply(503); }
      if (!object(tx) || tx.environment !== 'Sandbox' || tx.bundleId !== bundle ||
          !transactionId(tx.originalTransactionId) || !transactionId(tx.transactionId) ||
          !timestamp(tx.signedDate) || tx.signedDate > now + 60000 ||
          !timestamp(tx.expiresDate) || !timestamp(tx.purchaseDate) || tx.expiresDate <= tx.purchaseDate ||
          (tx.revocationDate != null && !timestamp(tx.revocationDate))) return reply(400);
      if (tx.productId !== product || typeof tx.appAccountToken !== 'string' ||
          tx.appAccountToken.toLowerCase() !== account || tx.inAppOwnershipType !== 'PURCHASED' ||
          tx.type !== 'Auto-Renewable Subscription' || tx.multiSeatInfo != null ||
          (tx.isUpgraded != null && tx.isUpgraded !== false)) return reply(200);
      event.p_account = account;
      event.p_original = tx.originalTransactionId;
      event.p_transaction = tx.transactionId;
      event.p_expires = iso(tx.expiresDate);
      event.p_revoked = timestamp(tx.revocationDate) ? iso(tx.revocationDate) : null;
    }
    try {
      const result = await deps.record(event);
      return reply(result === 'stored' || result === 'already_stored' ? 200 : 503);
    } catch {
      return reply(503);
    }
  };
}
