import nodemailer from 'npm:nodemailer@10.6.3';
import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { checkConnection } from './core.mjs';
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers});
const equal = (a: string, b: string) => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({error:'method_not_allowed'},405);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  // Dashboard service-role invocation only. Ordinary users and anon cannot run this diagnostic.
  if (!service || !token || !equal(token, service)) return json({error:'forbidden'},403);
  const result = await checkConnection(Deno.env.get('WELCOME_GMAIL_APP_PASSWORD'),
    (options: object) => nodemailer.createTransport(options));
  return json(result, result.ok ? 200 : 503);
});
