import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const bundle=async(path,resolve,contents,synthetic=false)=>{
  const result=await build({entryPoints:[path],define:{'import.meta.env.VITE_TEST11_SYNTHETIC':JSON.stringify(synthetic?'1':'0')},format:'cjs',platform:'node',jsx:'automatic',bundle:true,write:false,
    external:['react','react/jsx-runtime','lucide-react'],
    plugins:[{name:'inert',setup(b){
      b.onResolve({filter:resolve},args=>({path:args.path,namespace:'inert'}));
      b.onLoad({filter:/.*/,namespace:'inert'},args=>({contents:contents(args.path)}));
    }}]});
  const mod={exports:{}};
  new Function('require','module','exports',result.outputFiles[0].text)(require,mod,mod.exports);
  return mod.exports.default;
};
for(const [fn,actions] of [['church-youtube-live-source',['resolve','start','listener_token']],['church-live-feed-admin',['provision','credentials','listener_token']]]){
  test(fn+' denies restricted and unavailable sessions before issuing credentials or starting a stream',async()=>{
    let handler,grant;
    globalThis.Deno={serve:f=>{handler=f},env:{get:()=> 'fixture'}};
    const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:{verified_church_role:'PASTOR'}})};
    globalThis.inertClient={auth:{getUser:async()=>({data:{user:{id:'synthetic'}}})},from:()=>chain,
      rpc:async name=>{assert(['community_access_allowed','get_app_admin_role'].includes(name));return {data:name==='community_access_allowed'?grant:null}}};
    await bundle('supabase/functions/'+fn+'/index.ts',/^(npm:|jsr:)/,()=>`
      export const createClient=()=>globalThis.inertClient;
      export class Unavailable { constructor(){throw Error('unexpected provider call')} }
      export {Unavailable as LiveKitAPI,Unavailable as AccessToken,Unavailable as Innertube};
      export const IngressInput={};
    `);
    for(const action of actions)for(grant of [null,false]){
      const res=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify({action,churchId:'synthetic'})}));
      assert.equal(res.status,grant===null?503:403);
      assert.equal((await res.json()).error,grant===null?'moderation_check_unavailable':'community_access_restricted');
    }
  });
}
const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'});
for(const k of ['window','document','navigator','HTMLElement','Node'])Object.defineProperty(globalThis,k,{value:k==='window'?dom.window:dom.window[k],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {act,createElement:h}=require('react'),{createRoot}=require('react-dom/client');
const host=document.getElementById('root');
const ui=path=>bundle('src/components/'+path+'.tsx',/^@\/(?:lib\/(?:supabase|i18n|signInLanguage|privacyConfig|appAdminEngine)|components\/AuthForm)$/,()=>`
  export const useLanguage=()=>({language:globalThis.locale}),selectWelcomeLanguage=()=>{},openPrivacyPolicy=()=>{},getAppAdminRole=async()=>null;
  export const supabase=globalThis.mockAuth;
  export default function Stub(){return null}
`);
for(const lang of ['en','es'])test('signed-out '+lang+' support on welcome and sign-in without draft or credentials',async()=>{
  globalThis.locale=lang;
  const Welcome=await ui('WelcomeScreen'),root=createRoot(host);
  await act(async()=>root.render(h(Welcome,{onAuthed(){}})));
  function verify(){
    const a=host.querySelector('a[href^="mailto:"]');
    assert.equal(a.textContent,'solapath.team@gmail.com');assert.equal(a.getAttribute('href'),'mailto:solapath.team@gmail.com');
    assert(host.querySelector('a[href="https://solapath.app/support/"]'));
  }
  verify();
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent===(lang==='es'?'Ya tengo una cuenta':'I Already Have an Account')).click());
  verify();await act(async()=>root.unmount());
});
test('review gate rejects another session, missing role, low assurance and an attempt to use the safety role for administration',async()=>{
  for(const [user,eligible,level,safety,allowed] of [['other',true,'aal2',true,false],['fixture',false,'aal2',true,false],['fixture',true,'aal1',true,false],['fixture',true,'aal2',false,false],['fixture',true,'aal2',true,true]]){
    globalThis.mockAuth={rpc:async()=>({data:eligible}),auth:{
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{user:{id:user}}}}),
      mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:level}}),listFactors:async()=>({data:{totp:[]}})}
    }};
    const Gate=await ui('AdminMfaGate'),root=createRoot(host);
    await act(async()=>root.render(h(Gate,{safetyOnly:safety,currentProfileId:'fixture',onBack(){}},'private queue')));
    assert.equal(host.textContent.includes('private queue'),allowed);
    await act(async()=>root.unmount());
  }
});

test('synthetic account mode isolates Keychain reads and never clears regular sessions',async()=>{
  for(const testMode of [true,false]){
    const spy={calls:[],clear:0};
    globalThis.storageSpy=spy;
    const code=await build({entryPoints:['src/lib/secureStorage.ts'],bundle:true,write:false,platform:'node',format:'cjs',
      define:{'import.meta.env.VITE_TEST11_SYNTHETIC':JSON.stringify(testMode?'1':'0')},
      plugins:[{name:'storage',setup(b){
        b.onResolve({filter:/^@aparajita/},a=>({path:a.path,namespace:'stub'}));
        b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`
          const spy=globalThis.storageSpy;
          export const KeychainAccess={};
          export const SecureStorage={setKeyPrefix:async s=>spy.prefix=s,setDefaultKeychainAccess:async()=>{},setSynchronize:async()=>{},
            getItem:async k=>{spy.calls.push(spy.prefix+k);return null},removeItem:async()=>{throw Error('fixture')},clear:async()=>{spy.clear++}};
        `}));
      }}]});
    const mod={exports:{}};
    new Function('require','module','exports',code.outputFiles[0].text)(require,mod,mod.exports);
    await mod.exports.secureStorageAdapter.getItem('session');
    assert.deepEqual(spy.calls,[testMode?'solapath_r8_fhvagu_auth_session':'solapath_auth_session']);
    if(testMode){await assert.rejects(mod.exports.secureStorageAdapter.removeItem('session'));assert.equal(spy.clear,0)}
  }
});
