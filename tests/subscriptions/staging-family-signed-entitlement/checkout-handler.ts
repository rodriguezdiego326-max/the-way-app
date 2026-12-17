type Fields = Record<string, unknown>;
type Dependencies = {
  authenticate: (bearer: string) => Promise<string | null>;
  verify: (jws: string) => Promise<unknown>;
  record: (proof: Fields) => Promise<string>;
  now?: () => number;
  audit?: (category: string) => void;
};
const fixture = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const bundle = 'com.rfgforge.solapath.staging';
const product = 'com.rfgforge.solapath.staging.family.monthly';
const origins = new Set(['capacitor://localhost','http://localhost','http://localhost:3000','https://localhost']);
const object = (x: unknown): x is Fields => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const id = (x: unknown): x is string => typeof x === 'string' && /^\d{1,30}$/.test(x);
const ms = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x <= 8640000000000000;
const jws = (x: unknown, length: number): x is string =>
  typeof x === 'string' && x.length <= length && /^[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(x);

async function read(req: Request): Promise<unknown> {
  const limit = 67584;
  const length = req.headers.get('content-length');
  if (!req.body || (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) throw Error('body');
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, value = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) { void reader.cancel().catch(() => {}); throw Error('body'); }
      value += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(value + decoder.decode());
  } finally { reader.releaseLock(); }
}

export function makeStagingFamilyCheckout(deps: Dependencies) {
  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const headers = new Headers({ 'cache-control': 'no-store', 'content-type': 'application/json' });
    if (origin && origins.has(origin)) headers.set('access-control-allow-origin', origin);
    const json = (status: number, body: Fields) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !origins.has(origin)) return json(403, { status: 'unapproved_origin' });
    if (req.method === 'OPTIONS') {
      headers.set('access-control-allow-methods', 'POST, OPTIONS');
      headers.set('access-control-allow-headers', 'authorization, apikey, x-client-info, content-type');
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== 'POST') return json(405, { status: 'method_not_allowed' });
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return json(415, { status: 'unsupported_media' });
    }
    const token = req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];
    if (!jws(token, 8192)) return json(401, { status: 'authentication_required' });
    try {
      if (await deps.authenticate(token) !== fixture) return json(403, { status: 'staging_fixture_required' });
    } catch { return json(503, { status: 'authentication_unavailable' }); }

    let body;
    try { body = await read(req); } catch { return json(400, { status: 'invalid_receipt' }); }
    if (!object(body) || Object.keys(body).length !== 1 || !jws(body.signedTransaction, 65536)) {
      return json(400, { status: 'invalid_receipt' });
    }
    let tx;
    try { tx = await deps.verify(body.signedTransaction); }
    catch { return json(503, { status: 'apple_verification_unavailable' }); }
    const now = (deps.now ?? Date.now)();
    const rejectScope = (category: string) => {
      deps.audit?.(category);
      return json(409, { status: 'signed_receipt_scope_mismatch' });
    };
    if (!object(tx) || tx.bundleId !== bundle || tx.environment !== 'Sandbox' || tx.productId !== product) {
      return rejectScope('app_or_product_scope');
    }
    if (typeof tx.appAccountToken !== 'string' || tx.appAccountToken.toLowerCase() !== fixture) {
      return rejectScope('account_token_scope');
    }
    if (tx.type !== 'Auto-Renewable Subscription' || tx.inAppOwnershipType !== 'PURCHASED' ||
        tx.multiSeatInfo != null || (tx.isUpgraded != null && tx.isUpgraded !== false)) {
      return rejectScope('purchase_ownership_scope');
    }
    if (tx.revocationDate != null) return rejectScope('revoked_receipt');
    if (!id(tx.originalTransactionId) || !id(tx.transactionId) ||
        !ms(tx.purchaseDate) || !ms(tx.expiresDate) || !ms(tx.signedDate) ||
        tx.expiresDate <= tx.purchaseDate) return rejectScope('invalid_receipt_fields');
    if (tx.signedDate < tx.purchaseDate) return rejectScope('signed_before_period');
    if (tx.purchaseDate > now) return rejectScope('period_not_started');
    if (tx.signedDate > now + 60000) return rejectScope('signature_in_future');
    try {
      const outcome = await deps.record({
        p_account: fixture, p_original: tx.originalTransactionId, p_transaction: tx.transactionId,
        p_purchased: new Date(tx.purchaseDate).toISOString(), p_expires: new Date(tx.expiresDate).toISOString(),
        p_signed: new Date(tx.signedDate).toISOString(),
      });
      if (!['recorded', 'already_recorded'].includes(outcome)) {
        const reason = outcome === 'not_current'
          ? (tx.expiresDate <= now ? 'expired_unrecorded_receipt' : 'unclaimed_receipt_outside_checkout_window')
          : outcome === 'conflict' ? 'claim_conflict' : 'claim_rejected';
        deps.audit?.(reason);
        return json(409, { status: 'receipt_not_recorded' });
      }
      return json(200, {
        status: 'verified', environment: 'Sandbox', productId: product, transactionId: tx.transactionId,
      });
    } catch { return json(503, { status: 'receipt_storage_unavailable' }); }
  };
}
