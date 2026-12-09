import {makeProductionNotificationHandler} from './production-notification-http.ts';
import {apple,enabled,rpc,iso} from './runtime.ts';
// Apple's signed payload is the authentication boundary; no Supabase JWT.
Deno.serve(makeProductionNotificationHandler({
 enabled,verifier:apple,
 record:async e=>{
  const r=await rpc('billing_record_notification',{p_id:e.notificationId,p_hash:e.payloadHash,p_signed:iso(e.signedAtMs),p_type:e.notificationType,p_kind:e.kind,p_original:e.originalTransactionId??null,p_transaction:e.transactionId??null});
  return r==='stored'||r==='already_stored'||r==='conflict'?r:'unknown';
 }
}));
