// Scoped adapter for the four X509 members missing from hosted Supabase's Node compatibility layer.
// Apple's verifier retains all chain, marker, date, OCSP, JWS and application checks.
import { X509Certificate as NativeX509, verify as verifySignature, type KeyObject } from 'node:crypto';
import { Buffer } from 'node:buffer';
import jsrsasign from 'npm:jsrsasign@11.1.5';
export { createHash, verify } from 'node:crypto';

export class X509Certificate {
 #native:NativeX509;
 #der:Buffer;
 #parsed:InstanceType<typeof jsrsasign.X509>;
 constructor(der:Buffer){
  this.#native=new NativeX509(der); // Native DER parsing and implemented getters remain in use.
  this.#der=Buffer.from(der);
  this.#parsed=new jsrsasign.X509();
  this.#parsed.readCertHex(this.#der.toString('hex'));
 }
 get issuer():string{return this.#native.issuer;}
 get subject():string{return this.#native.subject;}
 get ca():boolean{return this.#native.ca;}
 get publicKey():KeyObject{return this.#native.publicKey;}
 get validFrom():string{return this.#native.validFrom;}
 get validTo():string{return this.#native.validTo;}
 get raw():Buffer{return Buffer.from(this.#der);}
 toString():string{return '-----BEGIN CERTIFICATE-----\n'+this.#der.toString('base64').match(/.{1,64}/g)!.join('\n')+'\n-----END CERTIFICATE-----\n';}
 get infoAccess():string|undefined{
  const aia=this.#parsed.getExtAIAInfo();
  if(!aia)return undefined;
  return [...aia.ocsp.map((url:string)=>'OCSP - URI:'+url),...aia.caissuer.map((url:string)=>'CA Issuers - URI:'+url)].join('\n');
 }
 verify(key:KeyObject):boolean{
  // Validate the signed DER bytes with native cryptography; never substitute a decoded-payload check.
  const inner=this.#parsed.getSignatureAlgorithmField();
  const outer=this.#parsed.getSignatureAlgorithmName();
  if(inner!==outer)return false;
  const algorithms:Record<string,{hash:string;keyType:string}>={
   SHA256withECDSA:{hash:'sha256',keyType:'ec'},SHA384withECDSA:{hash:'sha384',keyType:'ec'},SHA512withECDSA:{hash:'sha512',keyType:'ec'},
   SHA256withRSA:{hash:'sha256',keyType:'rsa'},SHA384withRSA:{hash:'sha384',keyType:'rsa'},SHA512withRSA:{hash:'sha512',keyType:'rsa'},
  };
  const algorithm=algorithms[inner];
  if(!algorithm||key.asymmetricKeyType!==algorithm.keyType)return false;
  const tbs=jsrsasign.ASN1HEX.getTLVbyList(this.#der.toString('hex'),0,[0],'30');
  if(typeof tbs!=='string')return false;
  return verifySignature(algorithm.hash,Buffer.from(tbs,'hex'),key,Buffer.from(this.#parsed.getSignatureValueHex(),'hex'));
 }
}
