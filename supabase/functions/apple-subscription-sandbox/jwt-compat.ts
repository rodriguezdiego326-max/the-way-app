// Normalize equivalent legacy-Deno curve names on one imported public key only.
// JWT algorithm, curve, signature and claim validation remain in jsonwebtoken.
import jwt from 'npm:jsonwebtoken@9.0.3';
import {createPublicKey,type KeyObject} from 'node:crypto';
import {Buffer} from 'node:buffer';
import jsrsasign from 'npm:jsrsasign@11.1.5';
const aliases:Record<string,{name:string;oidHex:string}>={
 p256:{name:'prime256v1',oidHex:'2a8648ce3d030107'},
 p384:{name:'secp384r1',oidHex:'2b81040022'},
 p521:{name:'secp521r1',oidHex:'2b81040023'},
};
export function normalizePublicKeyCurve(key:KeyObject):KeyObject{
 if(key.type!=='public'||key.asymmetricKeyType!=='ec')return key;
 const details=key.asymmetricKeyDetails;
 const alias=details?.namedCurve?aliases[details.namedCurve]:undefined;
 if(!alias)return key;
 const spki=Buffer.from(key.export({type:'spki',format:'der'})).toString('hex');
 if(jsrsasign.ASN1HEX.getVbyList(spki,0,[0,0],'06')!=='2a8648ce3d0201'||
    jsrsasign.ASN1HEX.getVbyList(spki,0,[0,1],'06')!==alias.oidHex)throw Error('public_key_curve_mismatch');
 Object.defineProperty(key,'asymmetricKeyDetails',{value:Object.freeze({...details,namedCurve:alias.name})});
 return key;
}
export default {
 ...jwt,
 verify:(token:string,encodedKey:string)=>jwt.verify(token,normalizePublicKeyCurve(createPublicKey(encodedKey))),
};
