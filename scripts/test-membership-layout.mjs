// Run with a local headless Chrome. No StoreKit, customer or network access.
import {build} from 'esbuild';
import {fixtures} from './membership-ui-fixtures.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const entry=`
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import Screen from './src/screens/MembershipScreen';
const language=document.documentElement.lang;
const f=globalThis.__membership={language,error:false,access:{owner:false,subscription:false,translation:false},
 links:[],billing:{enabled:true,plan:'free',checkoutEnabled:false},purchases:[],restores:0};
createRoot(document.getElementById('root')).render(createElement(Screen,{onBack:()=>{}}));
const check=()=>{
 const panel=document.querySelector('nav');
 const offers=[...document.querySelectorAll('button[aria-describedby]')];
 if(!panel||offers.length!==2||!offers.every(b=>b.hasAttribute('disabled')&&b.getAttribute('aria-label').includes('$5.99')))return;
 clearInterval(timer);
 const flags=[];
 if(document.documentElement.scrollWidth>innerWidth)flags.push('page width');
 for(const b of document.querySelectorAll('button, h1, h2, h3, p, li')){
  if(b.scrollWidth>b.clientWidth+1||b.getBoundingClientRect().right>innerWidth+1)flags.push(b.tagName+' '+b.textContent.slice(0,15));
 }
 const links=Array.from(panel.querySelectorAll('button'));
 if(links.length!==5||links.some(b=>b.getBoundingClientRect().height<44))flags.push('link size');
 if(offers.some(b=>!b.closest('section').contains(document.getElementById(b.getAttribute('aria-describedby')))))flags.push('offer context');
 if(!flags.length)links.forEach(b=>b.click());
 if(f.links.length!==5||f.purchases.length||f.restores)flags.push('navigation');
 parent.postMessage({name:window.name,flags},'*');
};
const timer=setInterval(check,50);
`;
const out=await build({stdin:{contents:entry,loader:'js',resolveDir:process.cwd()},bundle:true,write:false,minify:true,
 format:'iife',platform:'browser',jsx:'automatic',define:{'import.meta.env.MODE':'"production"','import.meta.env':'{}'},plugins:[{name:'stand-ins',setup(b){
  b.onResolve({filter:/^(@\/|@capacitor\/)/},args=>fixtures[args.path]?{path:args.path,namespace:'fixture'}:undefined);
  b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:fixtures[args.path],loader:'js'}));
 }}]});
const dir=mkdtempSync(join(tmpdir(),'membership-layout-'));
try{
 const file=join(dir,'test.html'),css=join(dir,'app.css');
 execFileSync('node_modules/.bin/tailwindcss',['-i','src/index.css','-o',css,'--minify']);
 const style=readFileSync(css,'utf8');
 assert.ok(style.includes('.premium-card'));
 const bundle=out.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script');
 let page=`<!doctype html><meta charset="utf-8"><body><script>
 addEventListener('message',e=>{const t=document.createElement('pre');t.textContent=JSON.stringify(e.data);document.body.append(t)});
 </script>`;
 let total=0;
 for(const lang of ['en','es'])for(const width of [320,402,430])for(const scale of [100,200]){
  const frame=`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><style>${style}html{font-size:${scale}%}</style><body><div id="root"></div><script>${bundle}</script></body></html>`;
  page+='<iframe width="'+width+'" name="'+lang+'-'+width+'-'+scale+'" height="850" srcdoc="'+frame.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></iframe>';
  total++;
 }
 writeFileSync(file,page);
 const html=execFileSync('google-chrome',['--headless','--disable-background-networking','--disable-gpu','--hide-scrollbars',
  '--user-data-dir='+join(dir,'profile'),'--virtual-time-budget=5500','--dump-dom',pathToFileURL(file).href],
  {timeout:35000,encoding:'utf8',maxBuffer:32000000});
 const reports=[...html.matchAll(/<pre>([^<]+)<\/pre>/g)].map(m=>JSON.parse(m[1]));
 for(const report of reports)console.log(report.name,report.flags.length?report.flags:'PASS');
 assert.equal(new Set(reports.map(r=>r.name)).size,total,'one rendered result per scenario');
 assert.equal(reports.filter(r=>r.flags.length).length,0);
}finally{rmSync(dir,{recursive:true,force:true})}
