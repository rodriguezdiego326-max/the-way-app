type Row = Record<string, unknown>;
type Identity = { account: string; session: string };
export type Dependencies = {
  authenticate: (token: string) => Promise<Identity|null>;
  verify: (jws: string) => Promise<unknown>;
  ledger: (actor: Identity, proof: Row|null) => Promise<unknown>;
  now?: () => number;
};
const row = (x: unknown): x is Row => !!x && typeof x === 'object' && !Array.isArray(x);
const numeric = (x: unknown) => typeof x === 'string' && /^\d{1,30}$/.test(x);
const timestamp = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x)>0 && Number(x)<=8640000000000000;
const iso = (x: number) => new Date(x).toISOString();
const bundleId = 'com.rfgforge.solapath';
const origin = 'capacitor://localhost';
const max = 67584;

// Only pass the output of Apple's Sandbox SignedDataVerifier here.
function normalize(tx: unknown, account: string, now: number) {
  if (!row(tx) || tx.environment !== 'Sandbox' || tx.bundleId !== bundleId ||
      typeof tx.appAccountToken !== 'string' || tx.appAccountToken.toLowerCase() !== account ||
      tx.type !== 'Auto-Renewable Subscription' || tx.inAppOwnershipType !== 'PURCHASED' ||
      tx.multiSeatInfo != null || (tx.isUpgraded != null && typeof tx.isUpgraded !== 'boolean') ||
      typeof tx.productId !== 'string' || !/^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/.test(tx.productId) ||
      !numeric(tx.transactionId) || !numeric(tx.originalTransactionId) ||
      !timestamp(tx.purchaseDate) || !timestamp(tx.expiresDate) || !timestamp(tx.signedDate) ||
      tx.purchaseDate > now || tx.expiresDate <= tx.purchaseDate || tx.signedDate < tx.purchaseDate ||
      tx.signedDate > now+60000) return null;
  return {environment:'Sandbox',bundleId,account,transaction:tx.transactionId,original:tx.originalTransactionId,
    product:tx.productId,purchased:iso(tx.purchaseDate),expires:iso(tx.expiresDate),signed:iso(tx.signedDate),
    invalidated:tx.revocationDate != null || tx.isUpgraded === true};
}
async function read(req:Request) {
  const length=req.headers.get('content-length');
  if(!req.body || (length!==null && (!/^\d+$/.test(length) || Number(length)>max))) return null;
  const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, raw='';
  try {
    for(;;){
      const part=await reader.read();
      if(part.done) break;
      size+=part.value.length;
      if(size>max){ void reader.cancel().catch(()=>{}); return null; }
      raw+=decoder.decode(part.value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode()) as unknown;
  } catch {return null;} finally {reader.releaseLock();}
}
export function customerSandbox(deps:Dependencies) {
  return async (req: Request) => {
    const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':origin,
      'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type'};
    const fail=(code:number)=>Response.json({status:'unavailable'},{status:code,headers});
    if(req.headers.has('origin') && req.headers.get('origin')!==origin) return fail(403);
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
    if(req.method!=='POST') return fail(405);
    if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json') return fail(415);
    const token=req.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
    if(!token) return fail(401);
    try {
      const actor=await deps.authenticate(token);
      if(!actor) return fail(401);
      const body=await read(req);
      if(!row(body)) return fail(400);
      const claim=body.action==='claim';
      if(claim ? Object.keys(body).length!==2 || typeof body.signedTransaction!=='string' ||
        body.signedTransaction.length>65536 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(body.signedTransaction)
        : body.action!=='status' || Object.keys(body).length!==1) return fail(400);
      // Authorize the active session before verification and again inside the atomic write.
      let result=await deps.ledger(actor,null);
      if(!row(result) || result.status!=='available') return fail(403);
      let product: unknown=null;
      if(claim){
        const tx=await deps.verify(body.signedTransaction as string);
        const proof=normalize(tx,actor.account,(deps.now??Date.now)());
        if(!proof) return fail(409);
        result=await deps.ledger(actor,proof);
        if(!row(result) || !['recorded','already_recorded'].includes(String(result.status)) ||
           result.transactionId!==proof.transaction) return fail(409);
        product=proof.product;
      }
      if(!row(result) || typeof result.checkoutEnabled!=='boolean' ||
        !['free','family','personal_plus'].includes(String(result.plan)) ||
        typeof result.evaluatedAt!=='string' || !Number.isFinite(Date.parse(result.evaluatedAt)) ||
        (result.plan==='free' ? result.expiresAt!==null :
          typeof result.expiresAt!=='string' || !(Date.parse(result.expiresAt)>Date.parse(result.evaluatedAt)))) return fail(503);
      return Response.json({environment:'Sandbox',bundleId,grantsAccess:false,status:result.status,
        sandboxPlan:result.plan,checkoutEnabled:result.checkoutEnabled,evaluatedAt:result.evaluatedAt,
        expiresAt:result.expiresAt,...(claim?{transactionId:result.transactionId,productId:product}:{})},{headers});
    } catch {return fail(503);}
  };
}
