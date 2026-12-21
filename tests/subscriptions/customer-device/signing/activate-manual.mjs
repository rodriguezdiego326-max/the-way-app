// Receipts must be supplied from separate live reviews, not fabricated by CI.
// Inputs contain public key, disposable identity metadata and digests only;
// actual passwords and Apple credentials are never part of fixture manifests.
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {validateActivation} from './activation-contract.mjs';
import {digest} from './fixture-binding.mjs';
const env=process.env;
const git=arg=>execFileSync('git',['rev-parse',arg],{encoding:'utf8'}).trim();
const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const input=x=>{
 need(typeof x==='string'&&x.length<=45000&&/^[A-Za-z0-9+/]+={0,2}$/.test(x),'invalid_review_input');
 const raw=Buffer.from(x,'base64').toString('utf8'),obj=JSON.parse(raw);
 need(Buffer.from(raw).toString('base64')===x&&JSON.stringify(obj)===raw,'noncanonical_review_input');
 return obj;
};
try{
 need(env.CM_BUILD_DIR===resolve('.')&&!Object.keys(env).some(k=>/^(VITE_|SUPABASE_)/.test(k)),'wrong_private_context');
 const source=git('HEAD'),tree=git('HEAD^{tree}'),now=Date.now();
 const binding=input(env.CUSTOMER_FIXTURE_BINDING_B64),receipt=input(env.CUSTOMER_HOST_RECEIPT_B64);
 const approved=validateActivation({env,source,tree,binding,receipt,key:env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY,now});
 const p='out/customer-device-private';mkdirSync(p,{recursive:false,mode:0o700});
 const write=(name,x)=>writeFileSync(p+'/'+name,JSON.stringify(x)+'\n',{flag:'wx',mode:0o600});
 write('binding.json',binding);write('host.json',receipt);
 write('activation.json',{source,tree,observedAt:now,deadline:now+24*60*1000,hostExpiresAt:approved.expiresAt,bindingSha256:digest(binding),hostReceiptSha256:digest(receipt)});
 console.log(JSON.stringify({status:'REVIEWED_ACTIVATION_BOUND',buildNumber:365,fixtureCount:approved.fixtureCount,routeCount:approved.routeCount,source,upload:false}));
}catch(e){console.error(/^[a-z_]+$/.test(e.message)?e.message:'activation_refused');process.exitCode=1}
