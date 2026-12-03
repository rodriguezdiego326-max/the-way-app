// Only the server may issue signed tickets. The database validates the HMAC,
// binds it to the exact operation and atomically consumes each ticket once.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type PushScope = "activity" | "reminder" | "cleanup";
export type SignedGate = "accepted" | "unauthorized" | "unavailable";
export function hasSignedHeaders(headers: Headers): boolean {
  return ["x-solapath-nonce", "x-solapath-time", "x-solapath-signature"].some(k => headers.has(k));
}
export function signedFields(headers: Headers, scope: PushScope, subject: string) {
  const nonce = headers.get("x-solapath-nonce") ?? "";
  const raw = headers.get("x-solapath-time") ?? "";
  const signature = headers.get("x-solapath-signature") ?? "";
  const issued = Number(raw);
  if (!UUID.test(nonce) || !/^[0-9]{1,12}$/.test(raw) ||
      !Number.isSafeInteger(issued) || String(issued) !== raw ||
      !/^[0-9a-f]{64}$/.test(signature)) return null;
  return { p_scope: scope, p_subject: subject, p_nonce: nonce, p_issued_at: issued, p_signature: signature };
}
export async function authorizeSignedPush(
  headers: Headers, scope: PushScope, subject: string,
  consume: (fields: NonNullable<ReturnType<typeof signedFields>>) => PromiseLike<{data: unknown; error: unknown}>,
): Promise<SignedGate> {
  const fields = signedFields(headers, scope, subject);
  if (!fields) return "unauthorized";
  try {
    const result = await consume(fields);
    if (result.error) return "unavailable";
    return result.data === true ? "accepted" : "unauthorized";
  } catch { return "unavailable"; }
}
