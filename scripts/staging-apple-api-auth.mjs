// Match Codemagic CLI's documented environment and AuthKey file resolution.
// Credentials are consumed only on the CI worker and never logged or retained.
import assert from 'node:assert/strict';
import {createPrivateKey,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
export function resolvePrivateKey(env,read=path=>readFileSync(path,'utf8'),home=homedir()){
 const value=env.APP_STORE_CONNECT_PRIVATE_KEY;
 if(value?.startsWith('@env:')){const v=env[value.slice(5)];assert.equal(typeof v,'string');return v;}
 if(value?.startsWith('@file:')){
  const path=value.slice(6).replace(/^~(?=\/)/,home).replace(/\$\{?([A-Z_][A-Z0-9_]*)\}?/g,(_,name)=>{assert.equal(typeof env[name],'string');return env[name];});
  return read(resolve(path));
 }
 if(value)return value;
 assert.match(env.APP_STORE_CONNECT_KEY_IDENTIFIER,/^[A-Z0-9]{10}$/);
 const filename='AuthKey_'+env.APP_STORE_CONNECT_KEY_IDENTIFIER+'.p8';
 for(const directory of ['./private_keys',home+'/private_keys',home+'/.private_keys',home+'/.appstoreconnect/private_keys']){
  try{return read(resolve(directory,filename));}catch(error){if(error.code!=='ENOENT')throw error;}
 }
 throw new Error('apple_key_unavailable');
}
export function makeToken(env,now=Math.floor(Date.now()/1000)){
 const key=createPrivateKey(resolvePrivateKey(env));
 assert.equal(key.asymmetricKeyType,'ec');assert.equal(key.asymmetricKeyDetails.namedCurve,'prime256v1');
 assert.match(env.APP_STORE_CONNECT_ISSUER_ID,/^[0-9a-f-]{36}$/i);assert.match(env.APP_STORE_CONNECT_KEY_IDENTIFIER,/^[A-Z0-9]{10}$/);
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const payload=encode({alg:'ES256',kid:env.APP_STORE_CONNECT_KEY_IDENTIFIER,typ:'JWT'})+'.'+
  encode({iss:env.APP_STORE_CONNECT_ISSUER_ID,iat:now-5,exp:now+240,aud:'appstoreconnect-v1'});
 return payload+'.'+sign('sha256',Buffer.from(payload),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
}

