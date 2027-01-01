// REVIEW ONLY — pure coordinator over future authority ports. No actual
// service role, evidence-worker login, Auth client or route registration.
// The actual persistence adapter must make each mutation a compare-and-set
// of the exact owner/closure/session, refuse legacy bypasses and require
// independently authenticated observation/approved data disposition.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type BoundClosure = Readonly<{ owner:string; closure:string; session:string }>;
type State='fenced'|'data_committed'|'auth_authorized'|'confirmed';
export type AuthorityState = BoundClosure & Readonly<{
 state:State;
 sessionBound:boolean;
 writersFenced:boolean;
 allWorkSettled:boolean;
 storageObservation:boolean;
 sharedRecordsDispositionApproved:boolean;
 retentionDispositionApproved:boolean;
 independentDataObservation:boolean;
 independentFinalObservation:boolean;
 authAbsent:boolean;
 sessionsAbsent:boolean;
 profileAbsent:boolean;
}>;
export interface AuthorityPort {
 read(scope:BoundClosure):Promise<AuthorityState|null>;
 // Atomic data erasure after independent storage evidence and approved data scope.
 commitData(scope:BoundClosure):Promise<boolean>;
 // Persistent authorization CAS: at most one finalizer, not a renewable lease.
 // Never issue a replacement based on timeout/API failure/ambiguous result.
 authorizeAuth(scope:BoundClosure):Promise<(BoundClosure & {finalizer:string})|null>;
}
export interface AuthRemovalPort {
 // Only bound owner from the existing trusted scope. Admin deletion return
 // is not independent evidence. Do not retry within this attempt.
 remove(owner:string, finalizer:string):Promise<boolean>;
}
type Result = {status:'pending';reason:'scope'|'admission'|'storage-or-disposition'|'data-result-unconfirmed'|'data-observation'|'authorization-unconfirmed'|'auth-result-unconfirmed'|'await-independent-confirmation'|'unexpected'} | {status:'complete'};
const pending=(reason:Extract<Result,{status:'pending'}>['reason']):Result=>({status:'pending',reason});
const same=(a:BoundClosure,b:BoundClosure)=>a.owner===b.owner&&a.closure===b.closure&&a.session===b.session;
const ready=(s:AuthorityState)=>s.sessionBound===true&&s.writersFenced===true&&s.allWorkSettled===true;
const scoped=(s:AuthorityState)=>s.storageObservation===true&&s.sharedRecordsDispositionApproved===true&&s.retentionDispositionApproved===true;
export async function advanceClosure(scope:BoundClosure,control:AuthorityPort,auth:AuthRemovalPort):Promise<Result>{
 if(!scope||![scope.owner,scope.closure,scope.session].every(x=>typeof x==='string'&&UUID.test(x)))return pending('scope');
 try {
   let s=await control.read(scope);
   if(!s||!same(s,scope))return pending('admission');
   // COMPLETE requires independent durable status, not successful Auth response.
   // A post-Auth public status route must instead use the original high-entropy
   // receipt and reveal no identity; this internal scope port is not that route.
   if(s.state==='confirmed')return s.independentFinalObservation===true&&s.independentDataObservation===true&&s.authAbsent===true&&s.sessionsAbsent===true&&s.profileAbsent===true&&scoped(s)&&s.writersFenced===true&&s.allWorkSettled===true?{status:'complete'}:pending('await-independent-confirmation');
   // An authorized attempt may have committed even if the response was lost.
   if(s.state==='auth_authorized')return pending('await-independent-confirmation');
   if(!ready(s))return pending('admission');
   if(!scoped(s))return pending('storage-or-disposition');
   if(s.state==='fenced'){
     let committed=false;
     try{committed=await control.commitData(scope);}catch{return pending('data-result-unconfirmed');}
     if(committed!==true)return pending('data-result-unconfirmed');
     s=await control.read(scope);
     if(!s||!same(s,scope)||s.state!=='data_committed')return pending('data-result-unconfirmed');
   }
   if(s.state!=='data_committed'||!ready(s)||!scoped(s))return pending('admission');
   if(s.independentDataObservation!==true||s.profileAbsent!==true||s.authAbsent!==false||s.sessionsAbsent!==false)return pending('data-observation');
   let issued:(BoundClosure&{finalizer:string})|null;
   try{issued=await control.authorizeAuth(scope);}catch{return pending('authorization-unconfirmed');}
   if(!issued||!same(issued,scope)||typeof issued.finalizer!=='string'||!UUID.test(issued.finalizer))return pending('authorization-unconfirmed');
   // If the operation fails, an independent authorized reader must distinguish
   // definite no-effect from unknown; there is no automatic lease release.
   try{
     if(await auth.remove(scope.owner,issued.finalizer)!==true)return pending('auth-result-unconfirmed');
   }catch{return pending('auth-result-unconfirmed');}
   return pending('await-independent-confirmation');
 }catch{return pending('unexpected');}
}
