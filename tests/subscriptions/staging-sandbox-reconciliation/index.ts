import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {Environment} from 'npm:@apple/app-store-server-library@3.1.0';
import {SignedDataVerifier} from './apple-verifier.mjs';
import {appleRootG3} from './appleRoot.ts';
import {X509Certificate} from './crypto-compat.ts';
import {createStagingEnvironment} from './staging-lock.ts';
import {makeSandboxReconciliationHandler} from './worker.ts';

const env = createStagingEnvironment(Deno.env);
const url = env.get('SUPABASE_URL');
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !serviceKey) throw new Error('missing_staging_configuration');

const root = Buffer.from(appleRootG3, 'base64');
if (createHash('sha256').update(root).digest('hex') !==
    '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179') {
  throw new Error('invalid_trust_root');
}
const certificate = new X509Certificate(root);
if (!certificate.verify(certificate.publicKey) || !certificate.raw.equals(root)) {
  throw new Error('certificate_runtime_unavailable');
}

const apple = new SignedDataVerifier([root], true, Environment.SANDBOX, 'com.rfgforge.solapath', undefined);
const db = createClient(url, serviceKey, {auth: {persistSession: false, autoRefreshToken: false}});
Deno.serve(makeSandboxReconciliationHandler({
  isAuthorized: async hash => {
    const {data, error} = await db.rpc('billing_sandbox_reconciliation_authorized', {p_hash: hash});
    if (error) throw new Error('authorization_unavailable');
    return data === true;
  },
  verifyNotification: jws => apple.verifyAndDecodeNotification(jws),
  verifyTransaction: jws => apple.verifyAndDecodeTransaction(jws),
  commit: async proof => {
    const {data, error} = await db.rpc('billing_commit_sandbox_expiry', proof);
    if (error) throw new Error('commit_unavailable');
    return data;
  },
}));
