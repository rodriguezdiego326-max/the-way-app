// Review-only Staging provider transport; not a deployed handler.
// Caller must authenticate exact synthetic subject/session and load scope from
// protected operator configuration, not from the request. claim() must be a
// durable, atomic, expiring global slot reservation, not a per-instance counter.
// No real provider calls are made by the tests; authorization stays separate.
export const POLICY=Object.freeze({
  project:'https://axlfbhiedcrefyffmfvs.supabase.co',
  endpoint:'https://api.openai.com/v1/chat/completions',
  model:'gpt-6-luna', maxCalls:8, maxBodyBytes:64000, maxOutputTokens:2000,
  maxWindowMs:30*60_000, budgetMicros:250000,
  // Conservative higher published long-context rates (USD per million tokens).
  inputMicrosPerMillion:200000, outputMicrosPerMillion:750000,
  // Allow 1,024 token envelope overhead beyond serialized request bytes.
  envelopeTokens:1024,
});
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&Object.keys(x).every(k=>keys.includes(k));
function deny(){throw Error('provider_qualification_denied')}
export function worstCaseMicros(calls,bytes,out){
  if(!Number.isSafeInteger(calls)||calls<1||calls>POLICY.maxCalls||!Number.isSafeInteger(bytes)||bytes<1||bytes>POLICY.maxBodyBytes||!Number.isSafeInteger(out)||out<1||out>POLICY.maxOutputTokens)deny();
  return Math.ceil(calls*((bytes+POLICY.envelopeTokens)*POLICY.inputMicrosPerMillion+out*POLICY.outputMicrosPerMillion)/1_000_000);
}
export function validateScope(scope,now){
  if(!exact(scope,['project','runId','approved','commercialRightsEnabled','startedAt','expiresAt','subjects','maxCalls','budgetMicros'])||scope.project!==POLICY.project||scope.approved!==true||scope.commercialRightsEnabled!==true||typeof scope.runId!=='string'||!UUID.test(scope.runId)||!Number.isSafeInteger(now)||!Number.isSafeInteger(scope.startedAt)||!Number.isSafeInteger(scope.expiresAt)||scope.startedAt>now||scope.expiresAt<=now||scope.expiresAt-scope.startedAt>POLICY.maxWindowMs||!Array.isArray(scope.subjects)||scope.subjects.length!==2||new Set(scope.subjects).size!==2||scope.subjects.some(id=>typeof id!=='string'||!UUID.test(id))||!Number.isSafeInteger(scope.maxCalls)||scope.maxCalls<1||scope.maxCalls>POLICY.maxCalls||
      scope.budgetMicros!==POLICY.budgetMicros||worstCaseMicros(scope.maxCalls,POLICY.maxBodyBytes,POLICY.maxOutputTokens)>scope.budgetMicros)deny();
}
export function validatePayload(body){
  if(typeof body!=='string'||new TextEncoder().encode(body).length>POLICY.maxBodyBytes)deny();
  let p;try {p=JSON.parse(body)} catch {deny()}
  if(!exact(p,['model','temperature','max_completion_tokens','reasoning_effort','messages','response_format'])||p.model!==POLICY.model||p.reasoning_effort!=='none'||typeof p.temperature!=='number'||!Number.isFinite(p.temperature)||p.temperature<0||p.temperature>1||!Number.isSafeInteger(p.max_completion_tokens)||p.max_completion_tokens<1||p.max_completion_tokens>POLICY.maxOutputTokens||
      !exact(p.response_format,['type'])||p.response_format.type!=='json_object'||!Array.isArray(p.messages)||p.messages.length!==2||p.messages.some((m,i)=>!exact(m,['role','content'])||m.role!==['system','user'][i]||typeof m.content!=='string'||m.content.length===0))deny();
  return {bytes:new TextEncoder().encode(body).length,output:p.max_completion_tokens};
}
// Safety dependency: the future hosted gateway must use an authenticated
// session/fixture check immediately before claim, and an atomic DB claim with
// the same run, unique attempt ID, pre-approved exact prompt digest, maximum
// global slots and unexpired scope.
// A timeout/lost response consumes a slot. Never refund or retry it here.
export function createBoundedProviderTransport({scope,clock,checkFixture,claim,send,sha256}){
  if([clock,checkFixture,claim,send,sha256].some(f=>typeof f!=='function'))deny();
  const frozen={...scope,subjects:Array.isArray(scope?.subjects)?[...scope.subjects]:scope?.subjects};
  validateScope(frozen,clock());
  return async ({account,session,attemptId,url,method,body})=>{
    validateScope(frozen,clock());
    if(!frozen.subjects.includes(account)||typeof session!=='string'||!UUID.test(session)||typeof attemptId!=='string'||!UUID.test(attemptId)||url!==POLICY.endpoint||method!=='POST')deny();
    const bound=validatePayload(body);
    const digest=await sha256(body);
    if(typeof digest!=='string'||!HASH.test(digest))deny();
    if(await checkFixture({account,session,runId:frozen.runId,expiresAt:frozen.expiresAt})!==true)deny();
    validateScope(frozen,clock());
    const receipt=await claim({runId:frozen.runId,account,session,attemptId,bodySha256:digest,expiresAt:frozen.expiresAt,maxCalls:frozen.maxCalls,maxCostMicros:worstCaseMicros(1,bound.bytes,bound.output)});
    if(receipt!==true)deny();
    validateScope(frozen,clock());
    // Recheck consent/session after the durable reservation immediately before
    // egress. A refusal still consumes the slot, never sends private content.
    if(await checkFixture({account,session,runId:frozen.runId,expiresAt:frozen.expiresAt})!==true)deny();
    validateScope(frozen,clock());
    return send({url:POLICY.endpoint,method:'POST',body,redirect:'error',credentials:'omit'});
  }
}
