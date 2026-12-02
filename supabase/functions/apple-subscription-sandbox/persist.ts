import { createHash } from 'node:crypto';

// Persistence helper for verified Apple SANDBOX samples (Stage 1).
// Called only after the owner gate, Apple signature verification, and the
// transaction policy checks in index.ts have all succeeded. The rpc
// dependency is injected so this module carries no Supabase client import;
// the caller passes (fn, args) => adminDb.rpc(fn, args) — never the bare
// adminDb.rpc method, which needs its client context.
// The timeout is attached via the builder's .abortSignal(signal) chain method
// (PostgrestBuilder in @supabase/postgrest-js 1.21.4), never a third rpc()
// options argument.

export type PersistenceOutcome = 'stored' | 'already_stored' | 'conflict' | 'rejected' | 'unknown';

const RPC_TIMEOUT_MS = 5000;

type RpcCall = (fn: string, args?: Record<string, unknown>) => {
  abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }>;
};

export async function persistVerifiedSample(
  signedTransaction: string,
  sample: { productId: string; expiresAt: string; state: string },
  userId: string,
  tx: Record<string, unknown>,
  rpc: RpcCall,
): Promise<{ outcome: PersistenceOutcome }> {
  // All fields below come from the VERIFIED decoded payload (tx) or values
  // already enforced by policy.ts — never from client-supplied input.
  const transactionId = typeof tx.transactionId === 'string' ? tx.transactionId : null;
  const originalTransactionId = typeof tx.originalTransactionId === 'string' ? tx.originalTransactionId : null;
  const appAccountToken = typeof tx.appAccountToken === 'string' ? tx.appAccountToken : null;
  const environment = typeof tx.environment === 'string' ? tx.environment : null;
  const bundleId = typeof tx.bundleId === 'string' ? tx.bundleId : null;
  const signedDateMs = typeof tx.signedDate === 'number' && Number.isFinite(tx.signedDate) ? tx.signedDate : null;

  // Explicit null/missing-field guard before the RPC: anything absent from
  // the verified payload is a hard rejection, never a silent default.
  if (!transactionId || !originalTransactionId || !appAccountToken || !environment || !bundleId || signedDateMs === null) {
    return { outcome: 'rejected' };
  }
  // A signedDate that does not survive round-tripping through a Date is not a
  // valid timestamp: reject instead of sending garbage to the database.
  // toISOString() THROWS (RangeError) for out-of-range values — verified by test.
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

    // Supabase client returns transport/network failures as { error }, it does
    // not always throw. Classify honestly:
    if (error) return { outcome: 'unknown' }; // commit may or may not have happened
    if (data === 'stored' || data === 'already_stored' || data === 'conflict' || data === 'rejected') {
      return { outcome: data };
    }
    // Unexpected or empty response: a malformed reply does not prove the
    // database rolled back, so the commit state is genuinely undetermined.
    return { outcome: 'unknown' };
  } catch {
    // Thrown transport errors and our own timeout also leave the commit state
    // genuinely undetermined.
    return { outcome: 'unknown' };
  } finally {
    clearTimeout(timer); // always runs, even on throw or early return
  }
}
