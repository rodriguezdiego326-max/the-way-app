import { PushNotifications } from '@capacitor/push-notifications';
import { awaitReminderWork } from './controller';

type Handle = { remove(): Promise<void> };
export interface RegistrationBridge {
  token(callback: (token: string) => void): Promise<Handle>;
  error(callback: () => void): Promise<Handle>;
  register(): Promise<void>;
}
const bridge: RegistrationBridge = {
  token: callback => PushNotifications.addListener('registration', event => callback(event.value)),
  error: callback => PushNotifications.addListener('registrationError', callback),
  register: () => PushNotifications.register(),
};

export async function registerReminderToken(
  parent: AbortSignal, native: RegistrationBridge = bridge, timeoutMs = 15000,
): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) abort();
  const timer = setTimeout(abort, timeoutMs);
  const handles: Handle[] = [];
  let finished = false;
  let resolveToken!: (token: string) => void;
  let rejectToken!: (error: Error) => void;
  const token = new Promise<string>((resolve, reject) => { resolveToken = resolve; rejectToken = reject; });
  // Observe even an early registrationError while listener installation awaits.
  void token.catch(() => undefined);
  async function listen(pending: Promise<Handle>): Promise<void> {
    const handle = await awaitReminderWork(pending.then(h => {
      if (finished) void h.remove().catch(() => undefined);
      else handles.push(h);
      return h;
    }), controller.signal);
    if (finished) void handle.remove().catch(() => undefined);
  }
  try {
    if (controller.signal.aborted) throw new Error('reminder_cancelled');
    await listen(native.token(resolveToken));
    await listen(native.error(() => rejectToken(new Error('registration_failed'))));
    if (controller.signal.aborted) throw new Error('reminder_cancelled');
    await awaitReminderWork(native.register(), controller.signal);
    return await awaitReminderWork(token, controller.signal);
  } finally {
    finished = true;
    clearTimeout(timer);
    parent.removeEventListener('abort', abort);
    // Removing listeners must not leave onboarding waiting on a native bridge.
    handles.forEach(h => { void h.remove().catch(() => undefined); });
  }
}
