import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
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
  type ReminderDeps,
} from "./core.ts";

// ============================================================
// SOLAPATH push-onboarding-reminder. Claims due onboarding reminder
// deliveries, authorizes EACH dispatch immediately before its APNs
// request, records the outcome per attempt token, and reports only
// sanitized aggregate counts. Rollout mode is enforced inside the
// database; this function never changes it. Kept strictly separate
// from the activity-push transport.
// ============================================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const name of REQUIRED_SECRET_NAMES) {
    env[name] = Deno.env.get(name) ?? undefined;
  }
  return env;
}

function createReminderDeps(): ReminderDeps {
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  return {
    claim: async (leaseSeconds, max) => {
      const { data, error } = await admin.rpc("claim_onboarding_reminder_batch", {
        p_lease_seconds: leaseSeconds,
        p_max: max,
      });
      if (error) throw new RpcTransportError("claim_failed");
      return (data ?? []) as ClaimRow[];
    },
    authorize: async (deliveryId, attemptToken) => {
      const { data, error } = await admin.rpc(
        "authorize_onboarding_reminder_dispatch",
        { p_delivery_id: deliveryId, p_attempt_token: attemptToken },
      );
      if (error) {
        const reason = refusalReasonFromMessage(error.message);
        if (reason) throw new RefusalError(reason);
        throw new RpcTransportError("authorize_failed");
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new RpcTransportError("authorize_empty_response");
      return row as AuthorizedDispatch;
    },
    record: async (args) => {
      const { error } = await admin.rpc("record_onboarding_reminder_result", {
        p_delivery_id: args.p_delivery_id,
        p_attempt_token: args.p_attempt_token,
        p_status: args.p_status,
        p_apns_id: args.p_apns_id,
        p_error_code: args.p_error_code,
        p_invalidate_device: args.p_invalidate_device,
        p_retryable: args.p_retryable,
      });
      if (error) throw new RpcTransportError("record_failed");
    },
    sendApns: (environment, deviceToken, apnsId, payload) =>
      sendApnsAlert(environment as ApnsEnvironment, deviceToken, apnsId, payload),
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
