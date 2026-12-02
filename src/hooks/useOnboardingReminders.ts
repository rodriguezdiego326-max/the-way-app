import { useEffect, useRef, useState } from 'react';
import { isPushSupported } from '@/lib/pushNotifications';
import { startOnboardingReminders } from '@/lib/onboardingReminders';
import type { OnboardingReminderController, ReminderSnapshot } from '@/lib/onboardingReminders/controller';

export interface ReminderCardModel extends ReminderSnapshot {
  supported: boolean;
  enable(): void;
  withdraw(): void;
  retry(): void;
}
export function useOnboardingReminders(userId: string | null, enabled: boolean, language: 'en' | 'es'): ReminderCardModel {
  const languageRef = useRef(language);
  languageRef.current = language;
  const owner = enabled ? userId : null;
  const controllerRef = useRef<{ owner: string; controller: OnboardingReminderController } | null>(null);
  const [state, setState] = useState<{ owner: string; snapshot: ReminderSnapshot } | null>(null);
  const supported = isPushSupported();
  useEffect(() => {
    if (!owner || !supported) return;
    const runtime = startOnboardingReminders(owner, () => languageRef.current);
    controllerRef.current = { owner, controller: runtime.controller };
    const unsubscribe = runtime.controller.subscribe(snapshot => setState({ owner, snapshot }));
    void runtime.controller.reconcile();
    return () => { unsubscribe(); runtime.stop(); controllerRef.current = null; };
  }, [owner, supported]);
  const snapshot = state?.owner === owner ? state.snapshot : { view: 'loading' as const, busy: true };
  const current = () => controllerRef.current?.owner === owner ? controllerRef.current.controller : null;
  return { ...snapshot, supported,
    enable: () => { void current()?.enable(); },
    withdraw: () => { void current()?.withdraw(); },
    retry: () => { void current()?.reconcile(); },
  };
}
