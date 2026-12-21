// Fabricated offline input only. Tokens do not contain a real signature.
const HALF=1800000, ACCT='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', SES='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRODUCT='com.rfgforge.solapath.family.monthly',BUNDLE='com.rfgforge.solapath', time=t=>new Date(t).toISOString();
const nid=tx=>'00000000-0000-4000-8000-'+tx.padStart(12,'0');
export function manufacture(t=Date.now()){
 const edge=t-3900000,first=edge-4*HALF,oldEnd=first-8*HALF;
 const receipt=(tx,o,start)=>({transaction_id:String(tx),original_id:o,account_id:ACCT,product_id:PRODUCT,purchased_at:time(start),expires_at:time(start+HALF),signed_at:time(start+1),invalidated:false,recorded_at:time(start+1123).replace('Z','456Z')});
 const notice=(tx,o,s,type='DID_RENEW',n=String(tx))=>({environment:'Sandbox',notification_id:nid(n),payload_hash:'a'.repeat(64),signed_at:time(s),notification_type:type,kind:'reconcile',original_transaction_id:o,transaction_id:String(tx),received_at:time(s+876).replace('Z','123Z'),state:'queued',available_at:time(s+20000),attempts:0,lease_until:null,lease_token:null});
 const oldR=Array.from({length:27},(_,i)=>receipt(1001+i,'100',oldEnd-(27-i)*HALF));
 const oldN=Array.from({length:6},(_,i)=>notice(1101+i,'100',oldEnd+i*HALF-20000));
 oldN.push(notice(1106,'100',oldEnd+6*HALF+1000,'EXPIRED','1199'));
 const nr=Array.from({length:4},(_,i)=>receipt(2001+i,'200',first+i*HALF)),nn=Array.from({length:4},(_,i)=>notice(2004+i,'200',edge+(i-1)*HALF-20000));
 const strip=n=>Object.fromEntries(Object.entries(n).filter(([k])=>!['state','available_at','attempts','lease_token','lease_until'].includes(k)));
 const snap={checkedAt:t,fixtureCount:1,fixture:{account_id:ACCT},account:ACCT,user:{id:ACCT,marker:'staging-family-expiry-v1',deleted_at:null,banned_until:null},
 session:{id:SES,user_id:ACCT,not_after:time(t+1200000)},sessionValid:true,release:false,binding:{enabled:false},enforcement:{enabled:false},grace:{enabled:false},windows:[],graceEvidence:[],retryEvidence:[],
 policy:{account_id:ACCT,old_original:'100',new_original:'200',old_terminal_tx:'1106',frozen:{receipts:oldR,notices:oldN.map(strip),retryEvidence:[]}},receipts:[...oldR,...nr],notices:[...oldN,...nn]};
 const proof=(tx,o,p)=>({transaction:String(tx),original:o,account:ACCT,environment:'Sandbox',bundle:BUNDLE,product:PRODUCT,reason:'RENEWAL',ownership:'PURCHASED',verified:true,revoked:false,upgraded:false,purchase:p,expiry:p+HALF,signed:t});
 const status=(transaction,code)=>({code,transaction,renewal:{original:transaction.original,environment:'Sandbox',product:PRODUCT,verified:true,retry:false,graceDeadline:null,signed:t}});
 const chain=[0,1,2].map(i=>({...proof(2005+i,'200',edge+i*HALF),notification:nid(String(2005+i))}));
 return {snapshot:snap,anchor:proof(2004,'200',edge-HALF),chain,oldStatus:status(proof(1106,'100',oldEnd+5*HALF),2),newStatus:status(chain.at(-1),1)};
}
export function mocks(p){
 const data=new Map(),calls=[],records={};
 const tx=(v,key)=>{const raw='t.'+key+'.x'; const value={transactionId:v.transaction,originalTransactionId:v.original,appAccountToken:v.account,environment:v.environment,bundleId:v.bundle,productId:v.product,type:'Auto-Renewable Subscription',inAppOwnershipType:v.ownership,transactionReason:v.reason,purchaseDate:v.purchase,expiresDate:v.expiry,signedDate:v.signed,isUpgraded:false};data.set(raw,value);records[key]=value;return raw};
 const renewal=(v,key)=>{const raw='r.'+key+'.x';const val={originalTransactionId:v.original,environment:v.environment,productId:v.product,isInBillingRetryPeriod:v.retry,gracePeriodExpiresDate:v.graceDeadline,signedDate:v.signed};data.set(raw,val);records[key]=val;return raw};
 const tr=new Map([p.anchor,...p.chain].map(v=>[v.transaction,tx(v,v.transaction)]));
 const response=(s,key)=>({environment:'Sandbox',bundleId:BUNDLE,data:[{lastTransactions:[{originalTransactionId:s.transaction.original,status:s.code,signedTransactionInfo:tx(s.transaction,key+'Tx'),signedRenewalInfo:renewal(s.renewal,key+'Renewal')}]}]});
 const old=response(p.oldStatus,'old'),nw=response(p.newStatus,'new');
 return {records,old,nw,calls,apple:{async getTransactionInfo(id){calls.push('tx:'+id);return {signedTransactionInfo:tr.get(id)}},async getAllSubscriptionStatuses(id){calls.push('status:'+id);return id===p.oldStatus.transaction.original?old:nw}},verifier:{async verifyAndDecodeTransaction(raw){if(!raw.startsWith('t.'))throw Error('fake type');return structuredClone(data.get(raw))},async verifyAndDecodeRenewalInfo(raw){if(!raw.startsWith('r.'))throw Error('fake type');return structuredClone(data.get(raw))}}};
}
