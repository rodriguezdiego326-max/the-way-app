import {releaseEnabled} from './deployment-gate.ts';
// Candidate hosted adapter. Generate the Deno module bundle from the tested sources.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {Buffer} from 'node:buffer';
import {makeAuthenticatedSubscriptionHandler} from './authenticated-subscription-api.ts';
import {createAppleServerAdapter} from './apple-server-adapter.ts';
const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!anon||!service)throw Error('missing_server_configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const iso=(x:number)=>new Date(x).toISOString();
async function rpc(name:string,args:Record<string,unknown>={}){
 const {data,error}=await admin.rpc(name,args);
 if(error)throw Error('billing_storage_unavailable');
 return data;
}
Deno.serve(makeAuthenticatedSubscriptionHandler({
 authenticate:async token=>{
  const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await client.auth.getUser(token);
  if(error||!data.user||!uuid(data.user.id))return null;
  // Only inspect session and assurance after Auth has verified the bearer token.
  let sid:unknown,aal2=false;
  try{
   const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
   sid=claims.session_id;
   aal2=claims.aal==='aal2';
  }catch{return null;}
  if(!uuid(sid))return null;
  return {account:data.user.id,session:sid,aal2};
 },
 sessionActive:async (account,session)=>await rpc('billing_check_active_session',{p_account:account,p_session:session})===true,
 enabled:()=>releaseEnabled({billingEnabled:Deno.env.get('SOLAPATH_PRODUCTION_BILLING_ENABLED'),releaseApproved:Deno.env.get('SOLAPATH_BILLING_RELEASE_APPROVED'),projectUrl:url,expectedProjectUrl:Deno.env.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL')},()=>rpc('billing_release_enabled')),
 askAllowance:async(account,session,aal2)=>{
  const approved=Deno.env.get('SOLAPATH_APPROVED_ASK_LIMITS');
  if(!approved||Deno.env.get('SOLAPATH_ASK_ALLOWANCE_ENABLED')!=='true')return null;
  const row=await rpc('billing_session_ask_allowance',{p_account:account,p_session:session,p_aal2:aal2});
  const caps=row?.caps;
  return caps&&approved==='v1:'+caps.free+':'+caps.personal_plus+':'+caps.family?row:null;
 },
 checkoutLimits:async()=>{
  // Changing a provisional seed must never change an offer automatically.
  const approved=Deno.env.get('SOLAPATH_APPROVED_ASK_LIMITS');
  if(!approved)return null;
  const caps=await rpc('billing_checkout_ask_limits');
  return caps&&approved==='v1:'+caps.free+':'+caps.personal_plus+':'+caps.family?caps:null;
 },
 checkoutEnabled:()=>Deno.env.get('SOLAPATH_NEW_PURCHASES_ENABLED')==='true',
 apple:()=>createAppleServerAdapter({environment:'Production',appAppleId:6803636196,issuerId:Deno.env.get('SOLAPATH_IAP_ISSUER_ID')??'',keyId:Deno.env.get('SOLAPATH_IAP_KEY_ID')??'',privateKey:Deno.env.get('SOLAPATH_IAP_PRIVATE_KEY')??''}),
 family:async (account,action)=>{
  if(action.action==='family_list')return await rpc('billing_list_family_seats',{p_actor:account});
  if(action.action==='family_invite')return await rpc('billing_invite_family_seat',{p_actor:account,p_family:action.familyId,p_recipient:action.recipientId});
  if(action.action==='family_accept')return await rpc('billing_accept_family_seat',{p_actor:account,p_invitation:action.invitationId});
  return await rpc('billing_revoke_family_seat',{p_actor:account,p_invitation:action.invitationId});
 },
 resolve:async account=>{
  const data=await rpc('billing_resolve_purchaser',{p_account:account});
  return data==='free'||data==='personal_plus'||data==='family'?data:null;
 },
 write:async o=>{
  const data=await rpc('billing_bind_purchase',{p_original:o.originalTransactionId,p_account:o.accountId,p_transaction:o.transactionId,p_observed:iso(o.observedAtMs),p_signed:iso(o.signedAtMs),p_product:o.productId,p_expires:iso(o.expiresAtMs)});
  if(!['stored','already_stored','ownership_conflict','rejected','stale','snapshot_conflict'].includes(data))throw Error('unknown_storage_outcome');
  return data;
 }
}));
