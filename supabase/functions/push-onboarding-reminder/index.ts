import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js";
import { sendApnsAlert, type ApnsEnvironment } from "../_shared/apns.ts";
import {
  REQUIRED_SECRET_NAMES,
  REMINDER_SECRET_HEADER,
  RefusalError,
  RpcTransportError,
  handlePushRequest,
  refusalReasonFromMessage,
  type AuthorizedDispatch,
  type ClaimRow,
  type DispatchOptions,
  type DispatchPhase,
  type EnvLike,
  type RecordArgs,
  type ReminderDeps,
} from "./core.ts";

// ============================================================
// SOLAPATH push-onboarding-reminder. Claims due onboarding reminder
// deliveries, authorizes EACH dispatch immediately before its APNs
// request, records the outcome per attempt token, and reports only
// sanitized aggregate counts. Rollout mode is enforced inside the
// database; this function never changes it. Kept strictly separate
// from the activity-push transport.
//
// Every outgoing request (claim/authorize/record RPCs and the APNs
// fetch) receives a real cancelling AbortSignal whose timeout is
// min(per-phase cap, remaining lease budget) — never a bare
// Promise.race: the underlying request is actually cancelled.
// ============================================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Per-request hard caps. Their worst-case sum per delivery (10+5+10+5 = 30s)
// fits far inside the pass's usable budget (lease 120s minus 15s margin), so
// a request never outlives either its cap or the lease.
const PHASE_TIMEOUT_MS: Record<DispatchPhase, number> = {
  claim: 10_000,
  authorize: 5_000,
  apns: 10_000,
  record: 5_000,
};

// The effective timeout is min(phase cap, remaining lease budget).
function phaseTimeoutMs(
  phase: DispatchPhase,
  options: DispatchOptions,
): number {
  return Math.max(1, Math.min(PHASE_TIMEOUT_MS[phase], options.remainingMs));
}

// Builds a signal that aborts with a TimeoutError reason after the effective
// timeout. The abort CANCELS the underlying request (postgrest-js forwards
// the signal to fetch; sendApnsAlert passes it to fetch directly). This is
// not Promise.race: the in-flight request is aborted, not merely abandoned.
function phaseSignal(
  phase: DispatchPhase,
  options: DispatchOptions,
): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException(`${phase} timeout`, "TimeoutError")),
    phaseTimeoutMs(phase, options),
  );
  if (typeof timer === "object" && timer !== null && "unref" in timer) {
    (timer as { unref(): void }).unref();
  }
  // Stop the timer once the request settles so it never fires spuriously
  // after the response is handled.
  controller.signal.addEventListener("abort", () => clearTimeout(timer), {
    once: true,
  });
  return controller.signal;
}

type RpcRow = Record<string, unknown>;

function isRecordArray(value: unknown): value is RpcRow[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "object" && item !== null)
  );
}

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readEnv(): EnvLike {
  const env: EnvLike = {};
  for (const name of REQUIRED_SECRET_NAMES) {
    env[name] = Deno.env.get(name) ?? undefined;
  }
  return env;
}

function createReminderDeps(): ReminderDeps {
  const admin: SupabaseClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  return {
    claim: async (leaseSeconds, max, options) => {
      // throwOnError() makes an error (including a cancellation) REJECT as a
      // thrown PostgrestError / AbortError instead of resolving with a
      // normal-shaped error object; abortSignal() hands the signal to the
      // underlying fetch so the request is actually cancelled.
      const { data, error } = await admin
        .rpc("claim_onboarding_reminder_batch", {
          p_lease_seconds: leaseSeconds,
          p_max: max,
        })
        .abortSignal(phaseSignal("claim", options))
        .throwOnError();
      if (error) throw new RpcTransportError("claim_failed");
      if (!isRecordArray(data)) throw new RpcTransportError("claim_failed");
      return data as ClaimRow[];
    },
    authorize: async (deliveryId, attemptToken, options) => {
      let data: unknown;
      try {
        const result = await admin
          .rpc("authorize_onboarding_reminder_dispatch", {
            p_delivery_id: deliveryId,
            p_attempt_token: attemptToken,
          })
          .abortSignal(phaseSignal("authorize", options))
          .throwOnError();
        data = result.data;
      } catch (rpcError) {
        // With throwOnError(), Postgrest errors (including refusals raised
        // by the RPC) and abort cancellations both land here as throws.
        const message =
          rpcError instanceof Error ? rpcError.message : undefined;
        const reason = refusalReasonFromMessage(message);
        if (reason) throw new RefusalError(reason);
        throw new RpcTransportError("authorize_failed");
      }
      // Authorization must return EXACTLY ONE row; anything else (zero rows,
      // multiple rows, non-array shapes) is rejected without sending.
      if (!isRecordArray(data) || data.length !== 1) {
        throw new RpcTransportError("authorize_invalid_response");
      }
      return data[0] as AuthorizedDispatch;
    },
    record: async (args: RecordArgs, options) => {
      const { error } = await admin
        .rpc("record_onboarding_reminder_result", {
          p_delivery_id: args.p_delivery_id,
          p_attempt_token: args.p_attempt_token,
          p_status: args.p_status,
          p_apns_id: args.p_apns_id,
          p_error_code: args.p_error_code,
          p_invalidate_device: args.p_invalidate_device,
          p_retryable: args.p_retryable,
        })
        .abortSignal(phaseSignal("record", options))
        .throwOnError();
      if (error) throw new RpcTransportError("record_failed");
    },
    sendApns: (environment, deviceToken, apnsId, payload, options) =>
      sendApnsAlert(
        environment as ApnsEnvironment,
        deviceToken,
        apnsId,
        payload,
        { signal: phaseSignal("apns", options) },
      ),
    now: () => Date.now(),
    log: (level, message) => {
      if (level === "error") console.error(message);
      else console.warn(message);
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  const result = await handlePushRequest(
    { method: req.method, secretHeader: req.headers.get(REMINDER_SECRET_HEADER) },
    readEnv(),
    createReminderDeps,
  );
  return json(result.body, result.status);
});
