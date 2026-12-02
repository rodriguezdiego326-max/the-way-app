import type { SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { sendApnsAlert, type ApnsEnvironment } from "../_shared/apns.ts";
import { waitWithSignal } from "../_shared/abort.ts";
import {
  RefusalError, RpcTransportError, refusalReasonFromMessage,
  isValidAuthorizedDispatch, isValidClaimBatch,
  type DispatchOptions, type DispatchPhase, type ReminderDeps,
} from "./core.ts";

const PHASE_TIMEOUT_MS: Record<DispatchPhase, number> = {
  claim: 10_000, authorize: 5_000, apns: 10_000, record: 5_000,
};

export async function withDeadline<T>(
  phase: DispatchPhase, options: DispatchOptions,
  run: (signal: AbortSignal) => PromiseLike<T>,
): Promise<T> {
  if (!Number.isFinite(options.remainingMs) || options.remainingMs <= 0) {
    throw new DOMException("Deadline exhausted", "TimeoutError");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(
    new DOMException("Request deadline", "TimeoutError"),
  ), Math.min(PHASE_TIMEOUT_MS[phase], options.remainingMs));
  try {
    return await waitWithSignal(run(controller.signal), controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// The production shell and adapter tests use the SAME implementation. A real
// Supabase client is injected; rpc is always invoked on its client instance.
export function createAdapters(admin: SupabaseClient): ReminderDeps {
  return {
    claim: (leaseSeconds, max, options) => withDeadline("claim", options, async signal => {
      const { data } = await admin.rpc("claim_onboarding_reminder_batch", {
        p_lease_seconds: leaseSeconds, p_max: max,
      }).abortSignal(signal).throwOnError();
      if (!isValidClaimBatch(data, max)) throw new RpcTransportError("claim_failed");
      return data;
    }),
    authorize: async (deliveryId, attemptToken, options) => {
      let data: unknown;
      try {
        data = await withDeadline("authorize", options, async signal => {
          const result = await admin.rpc("authorize_onboarding_reminder_dispatch", {
            p_delivery_id: deliveryId, p_attempt_token: attemptToken,
          }).abortSignal(signal).throwOnError();
          return result.data;
        });
      } catch (error) {
        const reason = refusalReasonFromMessage(error instanceof Error ? error.message : undefined);
        if (reason) throw new RefusalError(reason);
        throw new RpcTransportError("authorize_failed");
      }
      if (!Array.isArray(data) || data.length !== 1 || !isValidAuthorizedDispatch(data[0])) {
        throw new RpcTransportError("authorize_invalid_response");
      }
      return data[0];
    },
    record: (args, options) => withDeadline("record", options, async signal => {
      await admin.rpc("record_onboarding_reminder_result", { ...args })
        .abortSignal(signal).throwOnError();
    }),
    sendApns: (environment, token, id, payload, options) => withDeadline("apns", options, signal =>
      sendApnsAlert(environment as ApnsEnvironment, token, id, payload, { signal })),
    // Monotonic elapsed time, immune to wall-clock corrections during a pass.
    now: () => performance.now(),
    log: (level, message) => {
      if (level === "error") console.error(message);
      else console.warn(message);
    },
  };
}
