import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { Environment } from 'npm:@apple/app-store-server-library@3.1.0';
import { SignedDataVerifier } from './apple-verifier.mjs';
import { appleRootG3 } from './appleRoot.ts';
import { X509Certificate } from './crypto-compat.ts';
import { createStagingEnvironment } from './staging-lock.ts';
import { makeStagingFamilyCheckout } from './checkout-handler.ts';

const env = createStagingEnvironment(Deno.env);
const url = env.get('SUPABASE_URL');
const serviceKey = env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !serviceKey) throw new Error('missing_staging_configuration');

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const root = Buffer.from(appleRootG3, 'base64');
if (digest(root) !== '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179') {
  throw new Error('invalid_trust_root');
}
const certificate = new X509Certificate(root);
if (!certificate.verify(certificate.publicKey) || !certificate.raw.equals(root)) {
  throw new Error('certificate_runtime_unavailable');
}

const apple = new SignedDataVerifier([root], true, Environment.SANDBOX, 'com.rfgforge.solapath.staging', undefined);
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
Deno.serve(makeStagingFamilyCheckout({
  authenticate: async bearer => {
    const { data, error } = await db.auth.getUser(bearer);
    return error ? null : data.user?.id ?? null;
  },
  verify: jws => apple.verifyAndDecodeTransaction(jws),
  audit: category => console.info('staging_family_checkout_receipt:', category),
  record: async proof => {
    const { data, error } = await db.rpc('billing_record_staging_family_sandbox_claim', proof);
    if (error || typeof data !== 'string') throw new Error('staging_checkout_write_failed');
    return data;
  },
}));
