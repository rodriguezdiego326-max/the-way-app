// Only loaded by the disposable CLI test bundle. Proof labels select rows
// seeded by the runner. Neither the account nor the current plan comes from
// the request. No Apple connection, secrets, signing or real transactions.
export function createAppleServerAdapter(db){
 if(!/^http:\/\/(?:kong|supabase_kong_asklocal[0-9]+):8000$/.test(localRoot))throw Error('CLI only');
 const bundleId='com.rfgforge.solapath';
 const appAppleId=6803636196;
 const read=async query=>{
  const {data,error}=await query.single();
  if(error||!data)throw Error('missing fixture');
  return data;
 };
 return {
  environment:'Production',appAppleId,
  async verifyAndDecodeTransaction(label){
   if(!/^sample\.[0-9]+\.local$/.test(label))throw Error('fixture label required');
   const r=await read(db.from('checkout_cases').select('*').eq('tx',label.split('.')[1]));
   return {bundleId,environment:r.env,originalTransactionId:r.original,transactionId:r.tx,
    productId:bundleId+'.'+r.sku,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',
    appAccountToken:r.owner,purchaseDate:r.issued-10000,signedDate:r.issued,expiresDate:r.expires,
    ...(r.state===5?{revocationDate:r.issued}:{})};
  },
  async getAllSubscriptionStatuses(original){
   const r=await read(db.from('checkout_cases').select('tx,state').eq('original',original).eq('latest',true));
   return {bundleId,appAppleId,environment:'Production',data:[{lastTransactions:[{
    originalTransactionId:original,status:r.state,signedTransactionInfo:'sample.'+r.tx+'.local'
   }]}]};
  }
 };
}
