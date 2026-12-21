// Review-only helper. Never stores fixture passwords, tokens, service role
// keys, or user data. The signed-run controller must separately bind the
// reviewed source, actual marked fixture accounts, Apple audience and spend.
import {createHash} from 'node:crypto';
import {customerFixtureFetchV2} from './customer-network-v2.mjs';
const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
export const OFFLINE_KEY='sb_publishable_offline_fixture_only';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const insist=(ok)=>{if(!ok)throw Error('customer_fixture_package_contract_failed');};
const escapeRE=value=>value.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&');
const emailPattern=/solapath-owner-features-[a-z0-9-]{8,70}@example\.invalid/g;

export function livePackageContract(bytes,expectedDigest,key) {
  insist(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=16384);
  insist(typeof expectedDigest==='string'&&/^[0-9a-f]{64}$/.test(expectedDigest)&&hash(bytes)===expectedDigest);
  insist(typeof key==='string'&&/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(key)&&key!==OFFLINE_KEY);
  const configuration=JSON.parse(bytes.toString('utf8'));
  // Use the same validation as the actual compiled transport, including the
  // exact restricted origin, unique fixture IDs, family membership and no
  // extra config fields. Any schema drift fails the package check.
  customerFixtureFetchV2(origin,()=>{throw Error('network_disabled')},configuration);
  const emails=Object.keys(configuration.fixtures).sort();
  const quoted=v=>'["\x27]'+escapeRE(v)+'["\x27]';
  const keyName=v=>'(?:"'+v+'"|\x27'+v+'\x27|'+v+')';
  const pairs=Object.entries(configuration.fixtures).map(([email,id])=>quoted(email)+'\\s*:\\s*'+quoted(id));
  const familyPairs=Object.entries(configuration.families).map(([family,members])=>quoted(family)+'\\s*:\\s*\\[\\s*'+members.map(quoted).join('\\s*,\\s*')+'\\s*\\]');
  const object=items=>'\\{\\s*'+items.join('\\s*,\\s*')+'\\s*\\}';
  const cfgPattern=new RegExp(object([keyName('fixtures')+'\\s*:\\s*'+object(pairs),keyName('families')+'\\s*:\\s*'+object(familyPairs)]));
  return {
    digest:expectedDigest,fixtureCount:emails.length,familyCount:familyPairs.length,key,
    verifyJavaScript(js){
      insist(typeof js==='string'&&js.includes(key)&&!js.includes(OFFLINE_KEY));
      const actual=[...new Set(js.match(emailPattern)??[])].sort();
      insist(actual.length===emails.length&&actual.every((email,i)=>email===emails[i]));
      insist(cfgPattern.test(js));
      // Check the entire serialized config relationship, not just that
      // its mentioned identities occur somewhere else in the payload.
      // Unexpected extra families or pairings cannot match the entire literal.
      return {configurationSha256:expectedDigest,fixtureCount:emails.length,familyCount:familyPairs.length};
    }
  };
}
