import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyExpiry, collectExpiryChecks } from './expired-bearer-evidence.mjs';
const auth = {error_code:'bad_jwt',msg:'invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired'};
for (const status of [401,403]) test(`Auth ${status} explicit expiry`,()=>assert.equal(classifyExpiry('auth',{status,body:auth}).pass,true));
for (const [name,status,body] of [['generic 403',403,{}],['bad signature',403,{error_code:'bad_jwt',msg:'signature is invalid'}],['banned',403,{error_code:'user_banned',msg:'token is expired'}],['missing session',403,{error_code:'session_not_found'}],['success',200,auth],['rate limit',429,auth],['generic bad JWT',401,{code:'bad_jwt'}]]) test(name,()=>assert.equal(classifyExpiry('auth',{status,body}).pass,false));
for(const code of ['PGRST301','PGRST303']) test(code,()=>assert.equal(classifyExpiry('postgrest',{status:401,body:{code,message:'JWT expired'}}).pass,true));
test('generic RPC denial is inconclusive',()=>assert.equal(classifyExpiry('postgrest',{status:401,body:{code:'PGRST301'}}).pass,false));
test('explicit edge expiration',()=>assert.equal(classifyExpiry('edge',{status:401,body:{code:'JWT_EXPIRED'}}).pass,true));
test('generic edge denial is inconclusive',()=>assert.equal(classifyExpiry('edge',{status:401,body:{status:'unauthorized'}}).pass,false));
// Supabase documents these as general gateway failures. Expiration is one
// possible cause of the asymmetric/legacy codes, never sufficient proof.
for (const [code,reason] of [
  ['UNAUTHORIZED_ASYMMETRIC_JWT','gateway_asymmetric_jwt_rejected'],
  ['UNAUTHORIZED_LEGACY_JWT','gateway_legacy_jwt_rejected'],
  ['UNAUTHORIZED_NO_AUTH_HEADER','gateway_missing_auth_header'],
  ['UNAUTHORIZED_UNSUPPORTED_TOKEN_ALGORITHM','gateway_unsupported_algorithm'],
  ['UNAUTHORIZED_INVALID_JWT_FORMAT','gateway_invalid_jwt_format'],
]) test(code + ' does not prove expiration', () => {
  for (const status of [401,403]) {
    assert.deepEqual(classifyExpiry('edge',{status,body:{code,message:'Invalid JWT'}}),
      {pass:false,reason});
  }
});
test('gateway diagnostic headers cannot turn a denial into expiry proof', () => {
  const gatewayErrorCode = 'UNAUTHORIZED_ASYMMETRIC_JWT';
  assert.deepEqual(classifyExpiry('edge',{status:401,gatewayErrorCode,body:{code:401,message:'Invalid JWT'}}),
    {pass:false,reason:'gateway_asymmetric_jwt_rejected'});
  for (const code of ['JWT_EXPIRED','UNAUTHORIZED_LEGACY_JWT','bad_jwt']) {
    assert.deepEqual(classifyExpiry('edge',{status:401,gatewayErrorCode,body:{code,message:'token is expired'}}),
      {pass:false,reason:'inconsistent_response'});
  }
  assert.deepEqual(classifyExpiry('edge',{status:401,gatewayErrorCode:'private sentinel',body:{code:401}}),
    {pass:false,reason:'unclassified_denial'});
  assert.equal(classifyExpiry('edge',{status:200,gatewayErrorCode,body:{code:'JWT_EXPIRED'}}).reason,'unexpected_success');
});
test('documented gateway rejection is diagnostic, never explicit expiry proof', async () => {
  const code = 'UNAUTHORIZED_ASYMMETRIC_JWT';
  const request = async () => ({status:401,body:{code,message:'Invalid JWT'},gatewayErrorCode:code});
  const rows = await collectExpiryChecks([{name:'edge',layer:'edge',request}],()=>65100,100,65000);
  assert.deepEqual(rows,[{name:'edge',layer:'edge',httpStatus:401,pass:false,
    reason:'gateway_asymmetric_jwt_rejected',gatewayErrorCode:code}]);
});
test('gateway diagnostics cannot cross layers, leak arbitrary strings or mask conflicting evidence', async () => {
  for (const [layer,body,gatewayErrorCode,expectedPass] of [
    ['auth',auth,'UNAUTHORIZED_ASYMMETRIC_JWT',true],
    ['edge',{code:'JWT_EXPIRED'},'UNAUTHORIZED_ASYMMETRIC_JWT',false],
    ['edge',{message:'Invalid JWT'},'private sentinel',false],
    ['edge',{message:'Invalid JWT'},'UNAUTHORIZED_ASYMMETRIC_JWT, private sentinel',false],
    ['edge',{message:'Invalid JWT'},'JWT_EXPIRED',false],
  ]) {
    const rows = await collectExpiryChecks([{name:layer,layer,request:async()=>
      ({status:401,body,gatewayErrorCode})}],()=>65100,100,65000);
    assert.equal(rows[0].pass,expectedPass);
    const conflict=layer==='edge'&&body.code==='JWT_EXPIRED';
    assert.equal('gatewayErrorCode' in rows[0],conflict);
    if(conflict)assert.equal(rows[0].reason,'inconsistent_response');
    assert.ok(!JSON.stringify(rows).includes('private sentinel'));
  }
});
test('edge contradictory success fails',()=>assert.equal(classifyExpiry('edge',{status:401,body:{code:'JWT_EXPIRED',checkoutEnabled:true}}).pass,false));
test('continue independent probes after failure; sanitize receipt',async()=>{const result=await collectExpiryChecks([{name:'auth',layer:'auth',request:async()=>{throw Error('private sentinel')}},{name:'edge',layer:'edge',request:async()=>({status:401,body:{code:'JWT_EXPIRED',private:'private sentinel'}})},{name:'rpc',layer:'postgrest',request:async()=>({status:200,body:{private:'private sentinel'}})}],()=>100,99);assert.deepEqual(result.map(x=>x.pass),[false,true,false]);assert.equal(JSON.stringify(result).includes('private sentinel'),false);});
test('clock guard prevents request',async()=>{let called=false;const result=await collectExpiryChecks([{name:'auth',layer:'auth',request:async()=>{called=true;}}],()=>99,99);assert.equal(called,false);assert.equal(result[0].pass,false);});

test('legacy numeric Auth code must agree with the response', () => {
  assert.equal(classifyExpiry('auth',{status:403,body:{...auth,code:403}}).pass,true);
  for (const patch of [{code:401},{code:'session_not_found'},{message:'signature is invalid'},
    {error:'user_banned'},{user:{}},{access_token:'private'},{msg:[]},{msg:auth.msg + ', invalid signature'}]) {
    assert.equal(classifyExpiry('auth',{status:403,body:{...auth,...patch}}).pass,false);
  }
});

test('fixed diagnostic categories never expose provider messages', () => {
  for (const [code,msg,reason] of [
    ['bad_jwt','signature is invalid','invalid_signature'],
    ['session_not_found','private','session_missing'],
    ['session_expired','private','session_expired'],
    ['user_banned','private','user_banned'],
    ['bad_jwt','private','other_invalid_jwt'],
    ['unknown','private','unclassified_denial'],
  ]) {
    assert.deepEqual(classifyExpiry('auth',{status:403,body:{error_code:code,msg}}),{pass:false,reason});
  }
});

test('generic, malformed and cross-layer evidence cannot qualify', () => {
  for (const [layer,status,body] of [
    ['postgrest',403,{code:'PGRST303',message:'JWT expired'}],
    ['postgrest',401,{code:'PGRST303',message:'invalid claims'}],
    ['postgrest',401,auth], ['auth',401,{code:'JWT_EXPIRED'}],
    ['edge',401,{code:401,message:'Invalid JWT'}],
    ['edge',401,{code:'JWT_EXPIRED',message:'session missing'}],
    ['edge',401,{code:'JWT_EXPIRED',status:'active'}],
    ['edge',403,auth], ['auth',401,null], ['auth',401,[]],
  ]) assert.equal(classifyExpiry(layer,{status,body}).pass,false);
});

test('clock rollback and invalid clocks suppress individual probes', async () => {
  const times = [NaN, 99, 100, 65099, 65100];
  let calls = 0;
  const checks = times.map(() => ({name:'auth',layer:'auth',request:async()=>{
    calls++;
    return {status:401,body:auth};
  }}));
  const rows = await collectExpiryChecks(checks,()=>times.shift(),100,65000);
  assert.equal(calls,1);
  assert.deepEqual(rows.map(x=>x.pass),[false,false,false,false,true]);
});
