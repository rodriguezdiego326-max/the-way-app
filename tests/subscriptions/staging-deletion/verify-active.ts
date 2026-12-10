// Staging only. Call immediately after Auth verifies this exact bearer with
// getUser(token). The account comes from Auth. Decoding cannot verify a signature.
export async function verifyActive(
  admin: {
    rpc(name: "billing_check_active_session", args: { p_account: string; p_session: string }):
      PromiseLike<{ data: unknown; error: unknown }>;
  },
  token: string,
  userId: string,
): Promise<boolean> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  try {
    if (typeof userId !== "string" || !uuid.test(userId) || typeof token !== "string") return false;
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) return false;
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
    if (claims?.sub !== userId || typeof claims.session_id !== "string" || !uuid.test(claims.session_id)) {
      return false;
    }
    const { data, error } = await admin.rpc("billing_check_active_session", {
      p_account: userId,
      p_session: claims.session_id,
    });
    return error === null && data === true;
  } catch {
    return false;
  }
}
