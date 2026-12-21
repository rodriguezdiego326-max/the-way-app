// Pure DOM control: credentials, tokens, leases and JWS never enter this layer.
export function bindDeviceUI(doc,plugin){
 const el=id=>doc.getElementById(id);
 const buttons=['owner','adult','out','status','quote','buy','restore','invite','accept','revoke'];
 let role=null,price=null,busy=false,checkout=false,seat='none',tier='free';
 const message=s=>{el('message').textContent=s;};
 const render=()=>{
  for(const id of buttons)el(id).disabled=!plugin||busy;
  el('owner').hidden=el('adult').hidden=Boolean(role);el('out').hidden=!role;
  el('account').textContent=role==='owner'?'Synthetic owner':role==='adult'?'Synthetic adult':'Signed out';
  for(const id of ['status','quote','buy','restore','invite','accept','revoke'])el(id).disabled ||= !role;
  el('quote').disabled ||= role!=='owner'||!checkout;el('buy').disabled ||= role!=='owner'||!checkout||!price;
  el('restore').disabled ||= role!=='owner';el('invite').disabled ||= role!=='owner'||tier!=='family'||seat!=='none';
  el('revoke').disabled ||= role!=='owner'||!['pending','accepted'].includes(seat);
  el('accept').disabled ||= role!=='adult'||seat!=='pending';
  el('price').textContent=price?price+' / month · Sandbox':'Load the official Sandbox price.';
 };
 const clear=()=>{price=null;checkout=false;seat='none';tier='free';for(const id of ['plan','tier','seat'])el(id).textContent='—';};
 const update=v=>{
  if(!v||v.grantsAccess!==false||!['free','family'].includes(v.sandboxPlan)||!['free','family','personal_plus'].includes(v.sandboxFeatureTier)||!['none','pending','accepted','inactive','revoked'].includes(v.testSeat)||typeof v.checkoutEnabled!=='boolean'||(v.sandboxPlan==='family')!==(v.sandboxFeatureTier==='family')||(v.sandboxFeatureTier==='personal_plus'&&v.testSeat!=='accepted'))throw Error('unavailable');
  checkout=v.checkoutEnabled;seat=v.testSeat;tier=v.sandboxFeatureTier;
  el('plan').textContent=v.sandboxPlan==='family'?'Test Family':'Test Free';
  el('tier').textContent=tier==='personal_plus'?'Test Personal Plus':tier==='family'?'Test Family':'Test Free';
  el('seat').textContent=seat;
  if(!checkout)price=null;
 };
 const run=async fn=>{if(!plugin||busy)return;busy=true;render();try{await fn();}catch{clear();message('Unable to confirm. No automatic retry. Refresh status or contact the operator.');}finally{busy=false;render();}};
 for(const r of ['owner','adult'])el(r).addEventListener('click',()=>run(async()=>{const result=await plugin.signIn({role:r});if(result?.signedIn!==true||result.role!==r)throw Error('unavailable');role=r;clear();message('Signed in. Refresh status after the operator binds this device session.');}));
 el('out').addEventListener('click',()=>run(async()=>{const result=await plugin.signOut();role=null;clear();message(result?.serverConfirmed?'Signed out.':'Signed out locally. Operator must confirm server cleanup.');}));
 el('status').addEventListener('click',()=>run(async()=>{update(await plugin.status());message('Sandbox status confirmed.');}));
 el('quote').addEventListener('click',()=>run(async()=>{const q=await plugin.quote();if(q?.environment!=='Sandbox'||q.productId!=='com.rfgforge.solapath.staging.family.monthly'||q.introOffer!==false||typeof q.displayPrice!=='string'||!q.displayPrice||q.displayPrice.length>80)throw Error('unavailable');price=q.displayPrice;message('Review the price and continue only when approved for the test.');}));
 el('buy').addEventListener('click',()=>run(async()=>{if(!price||role!=='owner'||!checkout)throw Error('unavailable');const shown=price;clear();const v=await plugin.purchase({displayPrice:shown});if(v?.grantsAccess!==false)throw Error('unavailable');if(['pending','cancelled'].includes(v.status)){message('Sandbox purchase '+v.status+'. Do not retry checkout.');return;}update(v);message('Verified Sandbox receipt recorded. No customer access granted.');}));
 for(const id of ['restore','invite','accept','revoke'])el(id).addEventListener('click',()=>run(async()=>{update(await plugin[id]());message('Sandbox '+id+' completed.');}));
 clear();render();if(!plugin)message('This private qualification requires the signed Staging iPhone app.');
}
