// Validate an explicitly reviewed Staging device fixture manifest. No account
// credentials, service-role tokens, or household/member mutations belong here.
import {createHash} from 'node:crypto';
import {customerFixtureFetchV2} from '../customer-network-v2.mjs';
const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const marker='customer-device-qualification-v1';
const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const isObject=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>isObject(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>Array.isArray(x)?x.map(canonical):isObject(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export const digest=x=>sha(JSON.stringify(canonical(x)));
export function verifyBinding(binding,key,{source,now=Date.now()}={}){
 need(exact(binding,['version','project','bundle','source','marker','configuration','publicKeySha256','configurationSha256','issuedAt','expiresAt','releaseEnabled','familyMutations','providerCalls']),'unexpected_binding_fields');
 need(binding.version===1&&binding.project==='axlfbhiedcrefyffmfvs'&&binding.bundle==='com.rfgforge.solapath.staging'&&binding.marker===marker,'wrong_staging_binding');
 need(typeof source==='string'&&/^[a-f0-9]{40}$/.test(source)&&binding.source===source,'wrong_source_binding');
 need(typeof key==='string'&&/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(key)&&!/(offline|invalid|synthetic)/i.test(key)&&hex(binding.publicKeySha256)&&sha(key)===binding.publicKeySha256,'wrong_publishable_key');
 need(exact(binding.configuration,['fixtures','families'])&&hex(binding.configurationSha256)&&digest(binding.configuration)===binding.configurationSha256,'wrong_fixture_config');
 need(Number.isSafeInteger(binding.issuedAt)&&Number.isSafeInteger(binding.expiresAt)&&Number.isSafeInteger(now)&&binding.issuedAt<=now+1000&&binding.expiresAt>now&&binding.expiresAt-binding.issuedAt<=24*3600*1000,'stale_fixture_binding');
 need(binding.releaseEnabled===false&&binding.familyMutations===false&&binding.providerCalls===0,'unsafe_release_controls');
 // The transport validates exact syntactic identities; authority is separately
 // confirmed by the hosted operator with signed Auth, marked fixture users and
 // exact server-controlled household membership. Never treat this as proof.
 customerFixtureFetchV2(origin,()=>{throw Error('unexpected_network')},binding.configuration);
 // Keep the emitted literal deterministic (the exact checker expects this shape).
 const configuration={fixtures:canonical(binding.configuration.fixtures),families:canonical(binding.configuration.families)};
 return {configuration,source,configurationSha256:binding.configurationSha256,expiresAt:binding.expiresAt};
}
export async function verifyPublicKey(key,request){
 const url=origin+'/auth/v1/settings';
 const get=apikey=>request(url,{headers:{apikey},redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)});
 const [bad,good]=await Promise.all([get('sb_publishable_invalid_staging_control'),get(key)]);
 need(bad.status===401&&bad.url===url&&!bad.redirected&&good.status===200&&good.url===url&&!good.redirected&&(await good.json()).external?.email===true,'staging_auth_key_control_failed');
}
