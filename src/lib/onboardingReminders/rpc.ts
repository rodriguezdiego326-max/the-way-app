import type { SupabaseClient } from '@supabase/supabase-js';
import { awaitReminderWork } from './controller';
export type ReminderSession = { user: { id: string }; access_token: string } | null;

export function createSessionBoundRpc(
  userId: string,
  getSession: () => Promise<ReminderSession>,
  clientForToken: (token: string) => Pick<SupabaseClient, 'rpc'>,
  timeoutMs = 10000,
) {
  return async (name: string, args: Record<string, unknown>, parent: AbortSignal): Promise<unknown> => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    parent.addEventListener('abort', abort, { once: true });
    if (parent.aborted) abort();
    const timer = setTimeout(abort, timeoutMs);
    try {
      if (controller.signal.aborted) throw new Error('reminder_cancelled');
      const session = await awaitReminderWork(getSession(), controller.signal);
      if (!session || session.user.id !== userId) throw new Error('reminder_session_changed');
      // Fixed token provider: the request cannot adopt a different user's
      // credentials if global auth changes while the operation is in flight.
      const client = clientForToken(session.access_token);
      const result = await awaitReminderWork(client.rpc(name, args).abortSignal(controller.signal), controller.signal);
      if (result.error) throw new Error('reminder_request_failed');
      return result.data;
    } finally {
      clearTimeout(timer);
      parent.removeEventListener('abort', abort);
    }
  };
}
