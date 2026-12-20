/** Apple notification ingress candidates, without direct entitlement writes.
 * Verification infrastructure errors are retryable; malformed signed envelope is 400.
 * A future deployment must use Apple's official verifier, never a client-supplied status.
 */
import {classifyNotification,type AppleVerifier,type InboxWriter} from './notification-policy.ts';
const reply=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
type NotificationDependencies = {enabled:()=>Promise<boolean>;verifier:()=>AppleVerifier;record:InboxWriter;now?:()=>number};
function makeNotificationHandler(environment: 'Production' | 'Sandbox', deps: NotificationDependencies) {
 return async(req:Request)=>{
  if(req.method!=='POST')return reply(405);
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415);
  const limit=67584,length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))return reply(413);
  if(!req.body)return reply(400);
  try{if(!await deps.enabled())return reply(503)}catch{return reply(503)}
  const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let raw='',size=0,body:unknown;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});return reply(413)}raw+=decoder.decode(value,{stream:true});}
   body=JSON.parse(raw+decoder.decode());
  }catch{return reply(400)}finally{reader.releaseLock()}
  let event;
  try{event=await classifyNotification(body,deps.verifier(),{environment,appAppleId:6803636196,nowMs:(deps.now??Date.now)()})}
  catch(e){return reply(e instanceof Error&&e.message==='invalid_apple_notification'?400:503)}
  try{const outcome=await deps.record(event);return reply(outcome==='stored'||outcome==='already_stored'?200:503)}catch{return reply(503)}
 };
}

export function makeProductionNotificationHandler(deps: NotificationDependencies) {
 return makeNotificationHandler('Production', deps);
}

export function makeSandboxNotificationHandler(deps: Omit<NotificationDependencies, 'enabled'>) {
 // The Sandbox writer checks the database release lock in the same statement as persistence.
 return makeNotificationHandler('Sandbox', { ...deps, enabled: async () => true });
}
