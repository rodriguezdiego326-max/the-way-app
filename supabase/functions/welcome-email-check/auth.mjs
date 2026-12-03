import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
// Only exact configured project secret keys. Never accept a prefix alone or a user JWT.
export function authorized(headers, secretKeysJson) {
  const candidate = headers.get('apikey') || '';
  if (!candidate.startsWith('sb_secret_') || candidate.length > 512) return false;
  try {
    const keys = JSON.parse(secretKeysJson || '{}');
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return false;
    const supplied = Buffer.from(candidate);
    return Object.values(keys).some(key => {
      if (typeof key !== 'string' || !key.startsWith('sb_secret_')) return false;
      const expected = Buffer.from(key);
      return supplied.length === expected.length && timingSafeEqual(supplied, expected);
    });
  } catch { return false; }
}
export async function handle(req, env, check) {
  const reply = (body, status) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store' }
  });
  if (req.method !== 'POST') return reply({error:'method_not_allowed'},405);
  if (!authorized(req.headers, env('SUPABASE_SECRET_KEYS'))) return reply({error:'forbidden'},403);
  const result = await check(env('WELCOME_GMAIL_APP_PASSWORD'));
  return reply(result, result.ok ? 200 : 503);
}
