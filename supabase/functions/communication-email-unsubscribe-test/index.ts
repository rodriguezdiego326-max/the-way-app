import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

// Owner-issued test capabilities only. No email, recipient data, or account
// enumeration is returned. GET/link scanners never modify consent.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const reply = (status: number, data: Record<string, unknown>) =>
  new Response(JSON.stringify(data), { status, headers });

async function readSmallBody(req: Request): Promise<string | null> {
  const length = req.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > 512)) return null;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let result = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return result + decoder.decode();
      size += value.byteLength;
      if (size > 512) { await reader.cancel(); return null; }
      result += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { ok: false, status: "method_not_allowed" });
  if (new URL(req.url).search || req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return reply(400, { ok: false, status: "invalid_request" });
  try {
    const raw = await readSmallBody(req);
    if (raw === null) return reply(400, { ok: false, status: "invalid_request" });
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).join(",") !== "token" ||
      typeof body.token !== "string" || !/^[0-9a-f]{64}$/.test(body.token))
      return reply(400, { ok: false, status: "invalid_request" });
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply(503, { ok: false, status: "unavailable" });
    const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await service.rpc("communication_email_test_unsubscribe", { p_token: body.token });
    if (error || data !== true) return reply(503, { ok: false, status: "unavailable" });
    // Uniform result even for expired, invalid or already-used capabilities.
    return reply(200, { ok: true, status: "request_processed" });
  } catch { return reply(400, { ok: false, status: "invalid_request" }); }
});
