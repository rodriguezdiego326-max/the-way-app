const stagingReceiver = 'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-lifecycle';

export function makeLifecycleForwarder(
  verifyTransaction: (jws: string) => Promise<Record<string, unknown>>,
  send = fetch,
) {
  return async (signedPayload: string, signedTransaction: string): Promise<'forwarded' | 'unsupported' | 'unavailable'> => {
    try {
      const transaction = await verifyTransaction(signedTransaction);
      if (transaction.environment !== 'Sandbox' || transaction.bundleId !== 'com.rfgforge.solapath' ||
          transaction.type !== 'Auto-Renewable Subscription' || transaction.inAppOwnershipType !== 'PURCHASED' ||
          transaction.multiSeatInfo != null || typeof transaction.productId !== 'string' ||
          !/^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/.test(transaction.productId)) {
        return 'unsupported';
      }
      const response = await send(stagingReceiver, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({signedPayload}),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      return response.status === 200 ? 'forwarded' : 'unavailable';
    } catch {
      return 'unavailable';
    }
  };
}
