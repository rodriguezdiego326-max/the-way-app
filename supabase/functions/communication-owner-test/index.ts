import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import nodemailer from "npm:nodemailer@10.6.3";
import { sendApnsAlert } from "../_shared/apns.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
function reply(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Outcome = "accepted" | "failed" | "unknown";
type Claim = { id: string; channel: "email" | "push"; language: "en" | "es"; destination: string; title: string; body: string };

async function deliverEmail(c: Claim): Promise<Outcome> {
  const password = (Deno.env.get("WELCOME_GMAIL_APP_PASSWORD") || "").replace(/\s/g, "");
  if (!/^[a-zA-Z0-9]{16}$/.test(password)) return "failed";
  // A single confirmed account email only. No address lists, display-name
  // parsing, user-provided SMTP headers, HTML, or recipient substitution.
  if (!/^[^\s,;<>@"\\]+@[^\s,;<>@"\\]+\.[^\s,;<>@"\\]+$/.test(c.destination)) return "failed";
  const es = c.language === "es";
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: "solapath.team@gmail.com", pass: password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    logger: false, debug: false, tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const info = await Promise.race([
      transport.sendMail({
        from: { name: "SOLAPATH", address: "solapath.team@gmail.com" },
        to: { name: "", address: c.destination },
        subject: (es ? "[PRUEBA SOLAPATH] " : "[SOLAPATH TEST] ") + c.title.split("").map(char => {
          const code = char.charCodeAt(0);
          return code <= 31 || code === 127 ? " " : char;
        }).join("").trim().slice(0, 120),
        text: (es ? "Prueba privada para el propietario. No se requiere ninguna acción." : "Private owner-only test. No action is required.") + "\n\n" + c.body,
      }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { try { transport.close(); } finally { reject(new Error("deadline")); } }, 25000); }),
    ]);
    return Array.isArray(info.accepted) && info.accepted.some((x: unknown) => typeof x === "string" && x.toLowerCase() === c.destination.toLowerCase()) ? "accepted" : "unknown";
  } catch (err) {
    return (err as { code?: string })?.code === "EAUTH" ? "failed" : "unknown";
  } finally {
    clearTimeout(timer);
    try { transport.close(); } catch { /* Best effort cleanup. */ }
  }
}
async function deliverPush(c: Claim): Promise<Outcome> {
  if (!["APNS_KEY_ID","APNS_TEAM_ID","APNS_PRIVATE_KEY","APNS_TOPIC"].every(name => (Deno.env.get(name) || "").trim())) return "failed";
  // Generic test copy only; draft content never enters the lock-screen payload.
  const es = c.language === "es";
  const result = await sendApnsAlert("production", c.destination, c.id, {
    aps: { alert: { title: "SOLAPATH", body: es ? "Notificación de prueba privada." : "Private test notification." }, sound: "default" },
    solapath_type: "owner_communication_test",
    schema_version: 1,
  }, { signal: AbortSignal.timeout(12000) });
  return result.kind === "sent" ? "accepted" : result.kind === "failed" && result.retryable ? "unknown" : "failed";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ") || auth.length > 8192) return reply({ error: "unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "invalid_request" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).sort().join(",") !== "confirm,draft_id,installation_id,language,revision" ||
      typeof body.draft_id !== "string" || !uuid.test(body.draft_id) ||
      typeof body.revision !== "number" || !Number.isSafeInteger(body.revision) || body.revision < 1 ||
      (body.language !== "en" && body.language !== "es") ||
      (body.installation_id !== null && (typeof body.installation_id !== "string" || !uuid.test(body.installation_id))) ||
      body.confirm !== true) return reply({ error: "invalid_request" }, 400);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !secret) return reply({ error: "configuration_unavailable" }, 503);
  const caller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const service = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: userData, error: userError } = await caller.auth.getUser(auth.slice(7));
    const owner = userData?.user?.id;
    if (userError || !owner) return reply({ error: "unauthorized" }, 401);
    // The caller JWT must satisfy the owner/MFA/live-session checks in SQL.
    const { data: reservation, error: reserveError } = await caller.rpc("communication_external_reserve", {
      p_draft_id: body.draft_id, p_revision: body.revision, p_language: body.language,
      p_installation_id: body.installation_id, p_confirm: true,
    });
    if (reserveError) {
      const known = ["unresolved_owner_test","administrative_campaigns_paused","external_tests_paused","test_consent_required","eligible_owner_destination_required","draft_conflict_or_wrong_channel","test_rate_limit","invalid_destination","live_mfa_session_required","mfa_required","app_owner_required"];
      const error = known.includes(reserveError.message) ? reserveError.message : "reservation_failed";
      return reply({ error }, reserveError.code === "42501" ? 403 : 400);
    }
    if (!reservation || typeof reservation.id !== "string" || !uuid.test(reservation.id)) return reply({ error: "reservation_unconfirmed" }, 503);
    // An existing reservation is never retried, including unknown outcomes.
    if (reservation.created !== true) return reply({ id: reservation.id, status: reservation.status, duplicate: true, bulk_enabled: false });
    const { data: claim, error: claimError } = await service.rpc("communication_external_claim", { p_id: reservation.id, p_owner_id: owner });
    if (claimError) return reply({ error: "claim_unconfirmed" }, 503);
    if (!claim) return reply({ id: reservation.id, status: "unknown", duplicate: false, bulk_enabled: false }); // A missing claim does not establish delivery state; consult durable history.
    const c = claim as Claim;
    let outcome: Outcome = "unknown";
    try {
      if (c.id === reservation.id && typeof c.destination === "string" &&
        (c.language === "en" || c.language === "es") && typeof c.title === "string" && typeof c.body === "string") {
        if (c.channel === "email") outcome = await deliverEmail(c);
        else if (c.channel === "push") outcome = await deliverPush(c);
      }
    } catch { /* Uncertain provider outcome: do not retry. */ }
    const { data: recorded, error: recordError } = await service.rpc("communication_external_record", { p_id: reservation.id, p_owner_id: owner, p_status: outcome });
    if (recordError || recorded !== true) return reply({ id: reservation.id, status: "unknown", duplicate: false, bulk_enabled: false });
    return reply({ id: reservation.id, status: outcome, duplicate: false, bulk_enabled: false });
  } catch { return reply({ error: "test_unconfirmed_check_history" }, 503); }
});
