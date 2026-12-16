import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {createRemoteJWKSet,jwtVerify} from 'npm:jose@5.10.0';
import {createStagingEnvironment} from './staging-lock.ts';

const env = createStagingEnvironment(Deno.env);
const url = env.get('SUPABASE_URL'), key = env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key) throw Error('missing_staging_configuration');
const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'),{timeoutDuration:5000});
const repo = 'rodriguezdiego326-max/the-way-app';
const ref = 'refs/heads/codex/ios-staging-family-expiry-credentials';
const pem = "-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAvEHFxiNL2Yp+hTw5UJET\nzmpsQ9Uf5qES4P9LozPft+U1Gaj5n4Q5YgbHXpmOZDCNv+HwAvurEuPe9dXJMONI\nqrAjJkJdUroKvxCVsFwFbWPU61+cky+O2E9Hkv9JNNd3d1XObvFV2HOlXpSU5UFt\n1w7ilS/B6u7wWu8hvcqVrlmyATU7jv6Yza+FsSfYrUioeOM8g7fsanP6z+1/mimv\nxLuFewznuY3EydxnA/s6RNyFHXGJXhdql5RmRMrQKoKWW7mxi4EAjMpMWFfEAbs+\ngBzf/0nNy5GUUlMiC+HF4LoXic9E5G46wzqJumj2/Z9fPyq4KzbRRy0sQGXOnLju\n3mropYALGYXYr3mCVUNcF+8RUg2KU634tLUwoRJq206uqtTXcXYyu5+MPIv7Hko2\n6rfxxHbKE8AORvBV0LPFi8Mq0vfTa6cEoxiTvsx5OhcDP7gXWfz9vGO+mnuI002D\nRf51bSTFaxjRS488Fn7IEQ3fLHJYVYoWWLxs7WW8ivMlAgMBAAE=\n-----END PUBLIC KEY-----";
const spki=Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g,'')), character=>character.charCodeAt(0));
const json = (status:number, data:unknown) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

Deno.serve(async req=>{
  if(req.method!=='POST') return json(405,{status:'method_not_allowed'});
  const token=req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{100,8000})$/)?.[1];
  if(!token) return json(401,{status:'unauthorized'});
  try {
    const {payload}=await jwtVerify(token,keys,{issuer,audience:'solapath-family-device-credentials-v1',algorithms:['RS256'],maxTokenAge:'5m'});
    if(payload.repository!==repo||payload.repository_id!=='1340974872'||payload.ref!==ref||payload.event_name!=='push'
      || payload.runner_environment!=='github-hosted'
      || payload.workflow_ref!==repo+'/.github/workflows/staging-family-device-credentials.yml@'+ref) return json(401,{status:'unauthorized'});
    const {data:account,error:lookup}=await db.rpc('billing_staging_family_device_candidate');
    if(lookup||typeof account!=='string')return json(409,{status:'fixture_closed'});
    const password=Array.from(crypto.getRandomValues(new Uint8Array(18)), b=>b.toString(16).padStart(2,'0')).join('');
    let packet: string;
    try {
      const publicKey=await crypto.subtle.importKey('spki',spki,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
      const encrypted=await crypto.subtle.encrypt({name:'RSA-OAEP'},publicKey,
        new TextEncoder().encode(JSON.stringify({email:'family-expiry-sandbox@example.invalid',password})));
      packet=btoa(String.fromCharCode(...new Uint8Array(encrypted)));
    } catch { return json(503,{status:'packet_encryption_failed'}); }
    const {data,error}=await db.auth.admin.updateUserById(account,{password});
    if(error||data.user?.id!==account||data.user.email!=='family-expiry-sandbox@example.invalid') {
      return json(503,{status:'credential_rotation_failed'});
    }
    const saved=await db.rpc('billing_complete_staging_family_device_credentials',{p_account:account});
    if(saved.error||saved.data!==true)return json(503,{status:'credential_receipt_unconfirmed'});
    return json(200,{status:'STAGING_DEVICE_CREDENTIAL_ENCRYPTED',packet});
  } catch { return json(503,{status:'credential_unavailable'}); }
});
