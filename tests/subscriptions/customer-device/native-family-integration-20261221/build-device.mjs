// Run only in a disposable exact repository checkout; no upload or signing.
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
const here=dirname(fileURLToPath(import.meta.url)),dest=resolve('dist');
if(process.argv.length!==2||existsSync(dest)||Object.keys(process.env).some(k=>/^(VITE_|SUPABASE_)/.test(k)))throw Error('Expected empty isolated build environment');
const {build}=await import('vite');
await build({configFile:false,root:resolve(here,'device'),base:'./',publicDir:false,build:{outDir:dest,emptyOutDir:false,sourcemap:false,modulePreload:{polyfill:false}},logLevel:'warn'});
const html=readFileSync(resolve(dest,'index.html'),'utf8');
if(!html.includes("connect-src 'none'")||!html.includes('Content-Security-Policy')||!html.includes('Family subscription test')||/https?:\/\//i.test(html))throw Error('Unexpected web entry');
const output=readdirSync(dest,{recursive:true}).filter(x=>String(x).endsWith('.js')).map(x=>readFileSync(resolve(dest,x),'utf8')).join('\n');
if(!output.includes('SandboxFamilyQualification')||output.includes('AppleSubscriptionsPlugin')||output.includes('com.rfgforge.solapath.family.monthly')||output.includes('supabase.co'))throw Error('Unexpected executable web content');
console.log('Dedicated local-only web payload built; no public app, Auth or receipt egress from JavaScript.');
