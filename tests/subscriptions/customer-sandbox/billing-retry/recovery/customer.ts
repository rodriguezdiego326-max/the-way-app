// Assemble next to the pinned Staging V2 verifier and staging-lock modules.
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {Environment} from 'npm:@apple/app-store-server-library@3.1.0';
import {SignedDataVerifier} from './apple-verifier.mjs';
import {appleRootG3} from './appleRoot.ts';
import {X509Certificate} from './crypto-compat.ts';
import {customerSandbox} from './handler.ts';
import {createStagingEnvironment} from './staging-lock.ts';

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
Deno.serve(customerSandbox({
  authenticate: async token => {
    const {data,error}=await db.auth.getUser(token);
    if(error || !data.user) return null;
    // Decode only the bearer just verified by Auth. Never accept a user-provided session ID.
    const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
    if(claims.iss!==url+'/auth/v1' || claims.sub!==data.user.id || claims.role!=='authenticated' ||
       typeof claims.session_id!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(claims.session_id)) return null;
    return {account:data.user.id,session:claims.session_id};
  },
  verify: signed => apple.verifyAndDecodeTransaction(signed),
  ledger: async (actor,proof) => {
    const {data,error}=await db.rpc(proof === null ? 'billing_recover_sandbox_status' : 'billing_customer_sandbox', {
      p_account:actor.account,p_session:actor.session,...(proof === null ? {} : {p_proof:proof}),
    });
    if(error) throw Error('sandbox_storage_unavailable');
    return data;
  },
}));
