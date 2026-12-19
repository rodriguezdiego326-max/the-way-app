import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

// ============================================================
// SOLAPATH Delete Account Edge Function
// Identity comes only from the verified bearer JWT. The service
// role key stays inside this function and is never returned.
// Order: transactional app-data deletion, then permanent Auth user deletion.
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

async function readAppVersion(req: Request): Promise<string> {
  try {
    const body = await req.json();
    // The native client sends "version (build)". Keep diagnostic metadata
    // optional and never copy a free-form prefix into the retained audit.
    const value = body?.appVersion;
    return typeof value === "string" && value.length <= 32 &&
        /^[0-9]{1,4}(?:\.[0-9]{1,4}){1,2} \([0-9]{1,8}(?:\.[0-9]{1,3}){0,2}\)$/.test(value)
      ? value : "unknown";
  } catch {
    return "unknown";
  }
}

function verifiedSession(token: string, userId: string): string | null {
  try {
    const body = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { sub, session_id } = JSON.parse(atob(body.padEnd(Math.ceil(body.length / 4) * 4, "=")));
    return sub === userId && typeof session_id === "string" &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(session_id)
      ? session_id : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const token = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return json({ ok: false, error: "unauthorized" }, 401);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  try {
    const appVersion = await readAppVersion(req);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    const userId = userData?.user?.id;
    if (userError || !userId) return json({ ok: false, error: "unauthorized" }, 401);

    // Read only the exact token Auth verified. The body never identifies
    // either the account or the session. The RPC locks both before erasure.
    const session = verifiedSession(token, userId);
    if (!session) return json({ ok: false, error: "unauthorized" }, 401);
    const attempt = crypto.randomUUID();
    const { data: committed, error: dataError } = await admin.rpc("delete_account_for_session_v1", {
      p_session: session,
      p_attempt: attempt,
      p_user_id: userId,
      p_app_version: appVersion,
    });
    if (dataError?.code === "PT409") return json({ ok: false, error: "deletion_in_progress" }, 409);
    if (dataError?.code === "PT401" || (!dataError && committed === false)) return json({ ok: false, error: "unauthorized" }, 401);
    if (dataError || committed !== true) {
      console.error("account data deletion failed", dataError?.code);
      return json({ ok: false, error: "deletion_failed", step: "data" }, 500);
    }

    const { error: authError } = await admin.auth.admin.deleteUser(userId);
    if (authError) {
      console.error("auth user deletion failed", authError.status);
      if (authError.name === "AuthApiError" && authError.status) {
        await admin.rpc("release_closure_attempt_v1", { p_user_id: userId, p_attempt: attempt })
          .then(({ error }) => { if (error) console.error("closure release deferred"); },
                () => { console.error("closure release deferred"); });
      }
      return json({ ok: false, error: "deletion_failed", step: "auth" }, 500);
    }

    return json({ ok: true }, 200);
  } catch (err) {
    console.error("delete-account unexpected error", err instanceof Error ? err.name : "unknown");
    return json({ ok: false, error: "deletion_failed", step: "unknown" }, 500);
  }
});
