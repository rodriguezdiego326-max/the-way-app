// Fixed-value observations only. Original verifier results and exceptions are preserved.
import jsrsasign from 'npm:jsrsasign@11.1.5';
type AnyObject=Record<string,unknown>;
type DiagnosticCertificate={
 raw:{toString(encoding:string):string}; publicKey:unknown; subject:string; issuer:string;
 ca:boolean; validFrom:string; validTo:string; infoAccess?:string;
 verify(key:unknown):boolean;
};
const object=(v:unknown):v is AnyObject=>v!==null&&typeof v==='object';
const codes=new Set(['ERR_NOT_IMPLEMENTED','ERR_INVALID_ARG_TYPE','ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE','ERR_OSSL_EVP_UNSUPPORTED','ECONNRESET','ETIMEDOUT','ENOTFOUND']);
const names=new Set(['Error','TypeError','ReferenceError','RangeError','SyntaxError']);
const operations=['createHash','createHmac','getSPKIValue','getOCSPResponse','getSignatureValueHex','verifySignature','checkOCSPStatus','checkDates','verifyCertificateChainWithoutCaching','verifyJWT'];
export function classifyVerificationFailure(error:unknown):AnyObject{
 const result:AnyObject={errorKind:'unknown',runtimeCode:'unknown',runtimeIssue:'unknown',operation:'unknown'};
 try{
  for(let depth=0;depth<4&&object(error);depth++,error=error.cause){
   if(typeof error.name==='string'&&names.has(error.name))result.errorKind=error.name;
   if(typeof error.code==='string'&&codes.has(error.code))result.runtimeCode=error.code;
   const message=typeof error.message==='string'?error.message.slice(0,1000):'';
   if(/Buffer is not defined/.test(message))result.runtimeIssue='buffer_missing';
   else if(/not implemented/i.test(message))result.runtimeIssue='not_implemented';
   else if(/not a function/.test(message))result.runtimeIssue='unsupported_method';
   else if(/Cannot read properties of undefined/.test(message))result.runtimeIssue='undefined_member';
   else if(/requires curve/.test(message))result.runtimeIssue='curve_name_mismatch';
   else if(/algorithm|digest/i.test(message))result.runtimeIssue='algorithm_error';
   const stack=typeof error.stack==='string'?error.stack.slice(0,4000):'';
   const operation=operations.find(name=>stack.includes(name));
   if(operation)result.operation=operation;
  }
 }catch{/* Accessors supplied by an error cannot escape into logging. */}
 return result;
}
const check=(fn:()=>unknown):boolean|'error'=>{try{return fn()===true;}catch{return 'error';}};
const marker=(cert:DiagnosticCertificate,oid:string)=>{const x=new jsrsasign.X509();x.readCertHex(cert.raw.toString('hex'));return x.getExtInfo(oid)!==undefined;};
export function instrumentVerifier<T>(verifier:T,log:(event:AnyObject)=>void):T{
 const target=verifier as unknown as AnyObject;
 for(const stage of ['verifyJWT','verifyCertificateChainWithoutCaching','checkOCSPStatus','checkDates']){
  const original=target[stage];
  if(typeof original!=='function')throw Error('missing_verifier_stage');
  target[stage]=function(this:AnyObject,...args:unknown[]){
   const fail=(error:unknown):never=>{
    const event:AnyObject={event:'apple_verifier_stage_failure',stage,...classifyVerificationFailure(error)};
    if(stage==='verifyCertificateChainWithoutCaching'){
     const [roots,leaf,intermediate]=args as [DiagnosticCertificate[],DiagnosticCertificate,DiagnosticCertificate];
     event.chainChecks={rootSignature:check(()=>intermediate.verify(roots[0].publicKey)),rootIssuer:check(()=>intermediate.issuer===roots[0].subject),leafSignature:check(()=>leaf.verify(intermediate.publicKey)),leafIssuer:check(()=>leaf.issuer===intermediate.subject),intermediateCa:check(()=>intermediate.ca),leafMarker:check(()=>marker(leaf,'1.2.840.113635.100.6.11.1')),intermediateMarker:check(()=>marker(intermediate,'1.2.840.113635.100.6.2.1'))};
    }
    if(stage==='checkDates'){
     const [cert,date]=args as [DiagnosticCertificate,Date];
     event.dateChecks={fromParseable:check(()=>Number.isFinite(new Date(cert.validFrom).getTime())),toParseable:check(()=>Number.isFinite(new Date(cert.validTo).getTime())),notYetValid:check(()=>new Date(cert.validFrom).getTime()>date.getTime()+60000),expired:check(()=>new Date(cert.validTo).getTime()<date.getTime()-60000)};
    }
    if(stage==='checkOCSPStatus')event.ocspUrlPresent=check(()=>/^OCSP - URI:./m.test((args[0] as DiagnosticCertificate).infoAccess??''));
    try{log(event);}catch{/* Logging never changes verification. */}
    throw error;
   };
   try{
    const result=original.apply(this,args);
    return result&&typeof result.then==='function'?result.catch(fail):result;
   }catch(error){return fail(error);}
  };
 }
 return verifier;
}
