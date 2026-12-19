// Headless Chrome checks only local review text. No navigation to external destinations.
import {preview} from './membership-preview.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'membership-page-'));
try{
 const file=join(dir,'check.html');
 const widths=[320,402,1366];
 const content=preview.replaceAll('&','&amp;').replaceAll('"','&quot;');
 writeFileSync(file,'<!doctype html><meta charset="utf-8"><body>'+
   widths.map(w=>'<iframe width="'+w+'" height="850" srcdoc="'+content+'"></iframe>').join('')+
   `<script>
   window.addEventListener('load',()=>{
    for(const frame of document.querySelectorAll('iframe')){
     const doc=frame.contentDocument, width=Number(frame.width);
     const sections=[...doc.querySelectorAll('section')];
     const pairs=[...doc.querySelectorAll('div')];
     const fits=doc.documentElement.clientWidth===width && doc.documentElement.scrollWidth<=width &&
       sections.length===8 && doc.querySelectorAll('a').length===14 &&
       sections.every(s=>s.scrollWidth<=s.clientWidth && s.offsetHeight>0) &&
       pairs.length===4 && pairs.every(pair=>{
        const [en,es]=pair.children;
        return en.lang==='en' && es.lang==='es' &&
          (width<500 ? es.offsetTop>=en.offsetTop+en.offsetHeight : es.offsetLeft>=en.offsetLeft+en.offsetWidth);
       });
     document.body.append('LAYOUT_'+width+'_'+(fits?'PASS':'FAIL'));
    }
   });
   </script>`);
 const html=execFileSync('google-chrome',['--headless','--disable-background-networking','--disable-gpu',
   '--hide-scrollbars','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
   {encoding:'utf8',timeout:30000});
 for(const w of widths){
  assert.ok(html.includes('LAYOUT_'+w+'_PASS'),'review width '+w);
  console.log('PASS bilingual layout at '+w+'px');
 }
}finally{rmSync(dir,{recursive:true,force:true})}
