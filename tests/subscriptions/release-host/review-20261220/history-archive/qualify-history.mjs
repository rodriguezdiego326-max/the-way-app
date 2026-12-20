// Read-only historical Sandbox proof qualification; never grant or update access.
// Run only in a protected, owner-approved Staging V2 operator environment.
import { createHash } from 'node:crypto';
export const project = 'axlfbhiedcrefyffmfvs';
export const product = 'com.rfgforge.solapath.family.monthly';
export const bundle = 'com.rfgforge.solapath';
const interval = 30 * 60_000;
const skew = 90_000;
const id = x => typeof x === 'string' && /^[1-9]\d{0,29}$/.test(x);
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const epoch = x => Number.isSafeInteger(x) && x > 0 && x <= 8640000000000000;
const object = x => x != null && typeof x === 'object' && !Array.isArray(x);
const sha = x => createHash('sha256').update(x).digest('hex');
const fail = reason => { throw new Error(reason); };
const unique = xs => new Set(xs).size === xs.length;

export function qualifySnapshot(s, now) {
  if (!object(s) || !epoch(now) || s.project !== project || s.fixtureCount !== 1 ||
      s.fixtureMarked !== true || !uuid(s.account) || s.release !== false ||
      s.binding !== false || s.enforcement !== false || s.grace !== false ||
      s.windows !== 0 || s.crossAccountSeries !== 0 || !epoch(s.checkedAt) ||
      s.checkedAt > now || now-s.checkedAt > 60_000) fail('snapshot_scope');
  if (!Array.isArray(s.receipts) || s.receipts.length < 2 || s.receipts.length > 1000 ||
      !Array.isArray(s.notices) || !s.notices.length || s.notices.length > 1000) fail('snapshot_shape');
  const receipts = [...s.receipts];
  for (const r of receipts) {
    if (!object(r) || !id(r.transaction) || !id(r.original) || r.account !== s.account ||
        r.product !== product || !epoch(r.purchase) || !epoch(r.expiry) ||
        !epoch(r.signed) || r.purchase > s.checkedAt || r.expiry <= r.purchase ||
        r.signed > s.checkedAt + 60_000 || typeof r.invalidated !== 'boolean') fail('receipt_scope');
  }
  if (!unique(receipts.map(r => r.transaction)) || new Set(receipts.map(r => r.original)).size !== 1)
    fail('receipt_identity');
  const original = receipts[0].original;
  receipts.sort((a,b) => a.purchase-b.purchase);
  const latest = receipts.at(-1);
  if (latest.invalidated || latest.expiry <= s.checkedAt ||
      receipts.filter(r=>!r.invalidated&&r.purchase<=s.checkedAt&&r.expiry>s.checkedAt).length !== 1)
    fail('current_period_unconfirmed');
  for (const n of s.notices) {
    if (!object(n)||!uuid(n.notification)||!id(n.transaction)||n.original!==original||
        n.environment!=='Sandbox'||!epoch(n.signed)||n.signed>s.checkedAt+60_000||
        typeof n.type!=='string'||typeof n.kind!=='string'||
        !(n.phase===null||typeof n.phase==='string')) fail('notice_scope');
  }
  if (!unique(s.notices.map(n=>n.notification))) fail('duplicate_notification');
  const recorded = new Set(receipts.map(r=>r.transaction));
  const missing = s.notices.filter(n=>!recorded.has(n.transaction) &&
    ['SUBSCRIBED','DID_RENEW'].includes(n.type));
  if (!missing.length || missing.length > 12 || !unique(missing.map(n=>n.transaction))) fail('target_count');
  if (s.notices.some(n => n.transaction === latest.transaction &&
      ['REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'].includes(n.type))) fail('current_lifecycle_conflict');
  if (s.notices.some(n => n.transaction !== latest.transaction && n.signed >= latest.purchase &&
      ['SUBSCRIBED','EXPIRED','REVOKE'].includes(n.type))) fail('current_lifecycle_conflict');
  const slots = [];
  for (let i=1;i<receipts.length;i++) {
    const before=receipts[i-1],after=receipts[i];
    if (before.expiry>after.purchase) fail('overlapping_receipts');
    if (before.invalidated||after.invalidated||after.purchase-before.expiry>12*60*60_000) continue;
    if (before.expiry===after.purchase) continue;
    // Apple Sandbox may leave a short retry/delivery gap between confirmed
    // periods. No whole monthly test interval fits; do not invent one.
    if (after.purchase-before.expiry<interval) {
      if(missing.some(n=>n.signed>=before.expiry-skew&&n.signed<after.purchase))
        fail('unexplained_short_gap');
      continue;
    }
    if (before.expiry-before.purchase!==interval||after.expiry-after.purchase!==interval||
        (after.purchase-before.expiry)%interval!==0) fail('irregular_gap');
    for(let start=before.expiry;start<after.purchase;start+=interval)
      slots.push({purchase:start,expiry:start+interval});
  }
  if (slots.length!==missing.length) fail('unexplained_gap');
  const targets = missing.map(n=>{
    if(n.type!=='DID_RENEW'||n.kind!=='reconcile'||n.phase!==null||
       s.notices.filter(other=>other.transaction===n.transaction).length!==1)
      fail('nonordinary_or_conflicting_notice');
    const matches=slots.filter(t=>n.signed>=t.purchase-skew&&n.signed<=t.purchase);
    if(matches.length!==1||matches[0].expiry>latest.purchase) fail('ambiguous_gap');
    return {transaction:n.transaction,original,account:s.account,product,...matches[0]};
  });
  if(!unique(targets.map(t=>t.purchase))) fail('duplicate_gap');
  return targets.sort((a,b)=>a.purchase-b.purchase);
}

// Inject only the pinned Apple SDK signature verifier in a real operator run.
// Tests exercise the post-verification boundary, not Apple certificate validity.
export async function qualifyProofs(snapshot, deps) {
  if(!object(deps)||typeof deps.now!=='function'||typeof deps.getTransactionInfo!=='function'||
     typeof deps.verifyTransaction!=='function'||typeof deps.recheckSnapshot!=='function') fail('verification_unavailable');
  const targets=qualifySnapshot(snapshot,deps.now());
  const evidence=[];
  const archive=[];
  for(const t of targets) {
    let proof, tx;
    try {
      const result=await deps.getTransactionInfo(t.transaction);
      proof=result?.signedTransactionInfo;
      if(typeof proof!=='string'||proof.length>65536||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(proof)) fail('invalid_jws');
      tx=await deps.verifyTransaction(proof);
    } catch { fail('apple_proof_unverified'); }
    if(!object(tx)||tx.environment!=='Sandbox'||tx.bundleId!==bundle||
       tx.type!=='Auto-Renewable Subscription'||tx.inAppOwnershipType!=='PURCHASED'||
       tx.transactionReason!=='RENEWAL'||tx.revocationDate!=null||tx.revocationReason!=null||
       tx.isUpgraded===true||tx.multiSeatInfo!=null||tx.transactionId!==t.transaction||
       tx.originalTransactionId!==t.original||tx.appAccountToken!==t.account||
       tx.productId!==t.product||tx.purchaseDate!==t.purchase||
       tx.expiresDate!==t.expiry||!epoch(tx.signedDate)||tx.signedDate<t.purchase||
       tx.signedDate>deps.now()+60_000) fail('apple_proof_mismatch');
    const digest=sha(proof);
    evidence.push({purchase:t.purchase,expiry:t.expiry,proofSha256:digest});
    archive.push({...t,notification:snapshot.notices.find(n=>n.transaction===t.transaction).notification,
      signed:tx.signedDate,proofSha256:digest});
  }
  if(!unique(evidence.map(e=>e.proofSha256))) fail('duplicate_proof');
  // Re-read from the independent read-only Staging source after Apple calls.
  // Do not accept results if the ledger, lifecycle, scope or controls changed.
  const finalSnapshot = await deps.recheckSnapshot().catch(()=>fail('snapshot_recheck_unavailable'));
  qualifySnapshot(finalSnapshot,deps.now());
  const stable = s => JSON.stringify({
    scope:[s.project,s.fixtureCount,s.fixtureMarked,s.account,s.release,s.binding,s.enforcement,s.grace,s.windows,s.crossAccountSeries],
    receipts:s.receipts.map(r=>[r.transaction,r.original,r.account,r.product,r.purchase,r.expiry,r.signed,r.invalidated]).sort(),
    notices:s.notices.map(n=>[n.notification,n.transaction,n.original,n.environment,n.signed,n.type,n.kind,n.phase]).sort(),
  });
  if(stable(snapshot)!==stable(finalSnapshot)) fail('snapshot_changed');
  // Optional trusted operator boundary; no public caller or app endpoint.
  // The archive callback must obtain a new atomic exact-snapshot read before accepting.
  if(deps.archiveVerified!==undefined) {
    if(typeof deps.archiveVerified!=='function') fail('archive_unavailable');
    try {await deps.archiveVerified(finalSnapshot, archive);} catch {fail('archive_not_confirmed');}
  }
  // No raw JWS, transaction IDs, account IDs or credentials in the result.
  // Never interpret this as a current entitlement, a ledger write, or a grace pass.
  return {status:'history_only_verified',count:evidence.length,evidence};
}
