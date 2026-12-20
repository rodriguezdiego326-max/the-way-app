import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Profile } from '@/lib/types';
import { grantAiConsent, hasCurrentAiConsent } from '@/lib/aiConsent';
import AIProcessingConsentDialog from '@/components/AIProcessingConsentDialog';

type ConsentRequest = {
  owner: string;
  serial: number;
  resolve: (granted: boolean) => void;
  check: () => Promise<boolean>;
  granting: boolean;
};

export function useAiConsentGate(profile: Profile | null, onProfileUpdate?: () => void) {
  const [dialog, setDialog] = useState<ConsentRequest | null>(null);
  const pending = useRef<ConsentRequest | null>(null);
  const mountedOwner = useRef<string | null>(null);
  const sequence = useRef(0);
  const owner = profile?.id;
  useLayoutEffect(() => {
    mountedOwner.current = owner ?? null;
    setDialog(null);
    return () => {
      mountedOwner.current = null;
      const request = pending.current;
      pending.current = null;
      request?.resolve(false);
    };
  }, [owner]);

  const isCurrent = (request: ConsentRequest) =>
    pending.current === request && mountedOwner.current === request.owner;

  const settle = (request: ConsentRequest, granted: boolean) => {
    if (!isCurrent(request)) return;
    pending.current = null;
    setDialog(null);
    request.resolve(granted);
  };

  const ensureAiConsent = useCallback((check: () => Promise<boolean>): Promise<boolean> => {
    // No second waiter may replace or accidentally inherit the first decision.
    if (!owner || mountedOwner.current !== owner || pending.current) return Promise.resolve(false);
    if (hasCurrentAiConsent(profile)) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const request = { owner, serial: ++sequence.current, resolve, check, granting: false };
      pending.current = request;
      setDialog(request);
    });
  }, [owner, profile]);

  const handleAllow = async () => {
    const request = dialog;
    if (!request || !isCurrent(request) || request.granting) return;
    request.granting = true;
    try {
      if (!(await request.check()) || !isCurrent(request)) {
        settle(request, false);
        return;
      }
      await grantAiConsent(request.owner);
      if (!(await request.check()) || !isCurrent(request)) {
        settle(request, false);
        return;
      }
      settle(request, true);
      onProfileUpdate?.();
    } catch (error) {
      // A changed login or abandoned operation cannot keep the dialog alive.
      if (!isCurrent(request)) return;
      let confirmed = false;
      try { confirmed = await request.check(); } catch { /* fail closed */ }
      if (!confirmed || !isCurrent(request)) {
        settle(request, false);
        return;
      }
      throw error;
    } finally {
      request.granting = false;
    }
  };

  const consentDialog = (
    <AIProcessingConsentDialog
      key={dialog?.serial ?? 0}
      open={dialog !== null}
      onAllow={handleAllow}
      onNotNow={() => { if (dialog && !dialog.granting) settle(dialog, false); }}
    />
  );

  return { ensureAiConsent, consentDialog };
}
