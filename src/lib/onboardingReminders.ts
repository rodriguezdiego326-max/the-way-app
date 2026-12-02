import { createClient } from '@supabase/supabase-js';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from '@/lib/supabase';
import { secureStorageAdapter } from '@/lib/secureStorage';
import {
  currentAppBuild, getInstallationId, getPushSystemStatus, isPushSupported,
  requestSystemPushPermission, subscribeToAppResume,
} from '@/lib/pushNotifications';
import { awaitReminderWork, OnboardingReminderController } from './onboardingReminders/controller';
import { registerReminderToken } from './onboardingReminders/nativeRegistration';
import { createSessionBoundRpc } from './onboardingReminders/rpc';

const active = new Set<OnboardingReminderController>();
async function session() { return (await supabase.auth.getSession()).data.session; }
function rpcFor(userId: string) {
  return createSessionBoundRpc(userId, session, token => createClient(
    import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY,
    // Fixed token provider creates no second Auth client or persisted session.
    { accessToken: async () => token },
  ));
}
export function cancelOnboardingReminderWork(): void {
  active.forEach(controller => controller.dispose());
  active.clear();
}
export function startOnboardingReminders(userId: string, language: () => 'en' | 'es') {
  const controller = new OnboardingReminderController({
    assertSession: async () => {
      if ((await session())?.user.id !== userId) throw new Error('reminder_session_changed');
    },
    permission: getPushSystemStatus,
    requestPermission: requestSystemPushPermission,
    register: registerReminderToken,
    installation: getInstallationId,
    build: currentAppBuild,
    timezone: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } },
    language,
    rpc: rpcFor(userId),
  });
  active.add(controller);
  let disposed = false;
  const cleanup: Array<() => void> = [];
  const addCleanup = (off: () => void) => { if (disposed) off(); else cleanup.push(off); };
  void subscribeToAppResume(() => { void controller.reconcile(); }).then(addCleanup).catch(() => undefined);
  void PushNotifications.addListener('registration', event => {
    void controller.tokenChanged(event.value);
  }).then(handle => addCleanup(() => { void handle.remove().catch(() => undefined); })).catch(() => undefined);
  return {
    controller,
    stop: () => {
      disposed = true;
      controller.dispose(); active.delete(controller);
      cleanup.forEach(off => off());
    },
  };
}

// Stop stale work synchronously, then best-effort cleanup while still signed in.
// This never unregisters APNs or changes activity-push preferences.
export async function releaseOnboardingRemindersForSignOut(userId: string | null): Promise<void> {
  cancelOnboardingReminderWork();
  if (!userId || !isPushSupported()) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const installationId = await awaitReminderWork(secureStorageAdapter.getItem('push_installation_id'), controller.signal);
    if (installationId) await rpcFor(userId)('deregister_onboarding_reminder_device', { p_installation_id: installationId }, controller.signal);
  } catch { /* Best effort offline: the server's dispatch checks remain required. */ }
  finally { clearTimeout(timer); }
}
