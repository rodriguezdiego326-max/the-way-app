import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createAdapters } from "./adapters.ts";
import {
  REQUIRED_SECRET_NAMES,
  REMINDER_SECRET_HEADER,
  handlePushRequest,
  type EnvLike,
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
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  return createAdapters(admin);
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
