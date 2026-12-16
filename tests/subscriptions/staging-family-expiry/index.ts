import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {createRemoteJWKSet, jwtVerify} from 'npm:jose@5.10.0';
import {createStagingEnvironment} from './staging-lock.ts';

const env = createStagingEnvironment(Deno.env);
const origin = env.get('SUPABASE_URL');
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY');
const anonKey = env.get('SUPABASE_ANON_KEY');
if (!origin || !serviceKey || !anonKey) throw Error('missing_staging_configuration');
const options = {auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}};
const admin = createClient(origin, serviceKey, options);
const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'), {timeoutDuration: 5000});
const repository = 'rodriguezdiego326-max/the-way-app';
const ref = 'refs/heads/codex/staging-family-expiry-e2e';
const email = 'family-expiry-sandbox@example.invalid';
const marker = 'staging-family-expiry-v1';
const json = (status: number, value: unknown) => Response.json(value, {
  status, headers: {'Cache-Control': 'no-store'},
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, {status:'method_not_allowed'});
  const token = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{100,8000})$/)?.[1];
  if (!token) return json(401, {status:'unauthorized'});
  try {
    const {payload} = await jwtVerify(token, keys, {
      issuer, audience: 'solapath-staging-family-expiry-v1', algorithms: ['RS256'], maxTokenAge:'5m',
    });
    if (payload.repository !== repository || payload.repository_id !== '1340974872'
        || payload.ref !== ref || payload.event_name !== 'push'
        || payload.runner_environment !== 'github-hosted'
        || payload.workflow_ref !== repository + '/.github/workflows/staging-family-expiry-e2e.yml@' + ref) {
      return json(401, {status:'unauthorized'});
    }
  } catch { return json(401, {status:'unauthorized'}); }

  try {
    const {data: candidate, error: checkError} = await admin.rpc('billing_staging_sandbox_fixture_candidate');
    if (checkError || !candidate) return json(403, {status:'fixture_closed'});
    const password = crypto.randomUUID() + crypto.randomUUID();
    const setup = candidate.accountId
      ? await admin.auth.admin.updateUserById(candidate.accountId, {password})
      : await admin.auth.admin.createUser({
          email, password, email_confirm: true, app_metadata: {solapath_fixture: marker},
        });
    const user = setup.data.user;
    if (setup.error || !user || user.email !== email || user.role !== 'authenticated'
        || user.app_metadata.solapath_fixture !== marker) return json(503, {status:'fixture_account_unavailable'});
    const client = createClient(origin, anonKey, options);
    const {data, error} = await client.auth.signInWithPassword({email, password});
    if (error || data.user?.id !== user.id || !data.session) return json(503, {status:'fixture_session_unavailable'});
    const {data: expiresAt, error: armError} = await admin.rpc('billing_arm_staging_sandbox_membership', {p_account:user.id});
    if (armError || typeof expiresAt !== 'string') {
      await client.auth.signOut({scope:'local'});
      return json(503, {status:'fixture_arm_unavailable'});
    }
    return json(200, {
      accountId: user.id, expiresAt,
      accessToken: data.session.access_token, refreshToken: data.session.refresh_token,
    });
  } catch { return json(503, {status:'fixture_unavailable'}); }
});
