import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';

type PersistenceOutcome = 'stored' | 'already_stored' | 'conflict' | 'rejected' | 'unknown';

const RPC_TIMEOUT_MS = 5000;

type VerifiedTx = {
  transactionId: unknown;
  signedDate: unknown;
  originalTransactionId: unknown;
  appAccountToken: unknown;
  environment: unknown;
  bundleId: unknown;
};

type AdminDb = Pick<ReturnType<typeof createClient>, 'rpc'>;
type RpcCall = (fn: string, args?: Record<string, unknown>) => { abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }> };

export async function persistVerifiedSample(
  signedTransaction: string,
  sample: { productId: string; expiresAt: string; state: string },
  userId: string,
  tx: VerifiedTx,
  rpc: RpcCall,
): Promise<{ outcome: PersistenceOutcome }> {
  const transactionId = typeof tx.transactionId === 'string' ? tx.transactionId : null;
  const originalTransactionId = typeof tx.originalTransactionId === 'string' ? tx.originalTransactionId : null;
  const appAccountToken = typeof tx.appAccountToken === 'string' ? tx.appAccountToken : null;
  const environment = typeof tx.environment === 'string' ? tx.environment : null;
  const bundleId = typeof tx.bundleId === 'string' ? tx.bundleId : null;
  const signedDateMs = typeof tx.signedDate === 'number' && Number.isFinite(tx.signedDate) ? tx.signedDate : null;

  if (!transactionId || !originalTransactionId || !appAccountToken || !environment || !bundleId || signedDateMs === null) {
    return { outcome: 'rejected' };
  }
  // A signedDate that does not survive round-tripping through a Date is not a
  // valid timestamp: reject instead of sending garbage to the database.
  // toISOString() THROWS (RangeError) for out-of-range values, it does not
  // return "Invalid Date".
  let signedDateIso: string;
  try {
    signedDateIso = new Date(signedDateMs).toISOString();
  } catch {
    return { outcome: 'rejected' };
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(signedDateIso)) {
    return { outcome: 'rejected' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
  try {
    const { data, error } = await rpc('record_apple_sandbox_transaction', {
      p_transaction_id: transactionId,
      p_signed_date: signedDateIso,
      p_signed_payload_hash: createHash('sha256').update(signedTransaction).digest('hex'),
      p_user_id: userId,
      p_original_transaction_id: originalTransactionId,
      p_app_account_token: appAccountToken,
      p_environment: environment,
      p_bundle_id: bundleId,
      p_product_id: sample.productId,
      p_state: sample.state,
      p_expires_at: sample.expiresAt,
    }).abortSignal(controller.signal);

    if (error) return { outcome: 'unknown' }; // transport-level: commit state undetermined
    if (data === 'stored' || data === 'already_stored' || data === 'conflict' || data === 'rejected') {
      return { outcome: data };
    }
    // Unexpected/empty response: a malformed reply does not prove the database
    // rolled back, so the commit state is genuinely undetermined.
    return { outcome: 'unknown' };
  } catch {
    return { outcome: 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}
