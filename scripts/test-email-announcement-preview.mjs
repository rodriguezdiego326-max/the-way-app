import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
const source=readFileSync(new URL('../src/lib/emailAnnouncementTemplate.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {renderEmailAnnouncementPreview:render}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const draft={title_en:'Peace & <faith>\r\nBcc: no',body_en:'<script>alert(1)</script>\n<img src="https://example.invalid"> & "quoted"',title_es:'Creciendo en la fe',body_es:'Gracia y oración.'};
test('branded bilingual previews are escaped and have inactive links and address blocker',()=>{
 const en=render(draft,'en'),es=render(draft,'es');
 assert.doesNotMatch(en.subject,/[\r\n]/);
 assert.ok(en.html.includes('&lt;script&gt;')&&!en.html.includes('<script>'));
 assert.ok(en.html.includes('&lt;img')&&!en.html.includes('<img'));
 assert.ok(en.html.includes('&amp;')&&en.html.includes('&quot;'));
 assert.ok(es.html.includes('lang="es"')&&es.html.includes('Gracia y paz a ti.')&&!es.html.includes('Bcc:'));
 assert.ok(en.html.includes('Grace and peace to you.')&&!en.html.includes('Creciendo'));
 assert.ok(en.text.includes(draft.body_en)&&es.text.includes(draft.body_es));
 assert.ok(!en.html.includes('href=')&&en.html.includes('LINKS INACTIVE'));
 assert.ok(en.html.includes('Verified mailing address required'));
 for(const patch of [{title_en:''},{title_en:'x'.repeat(121)},{body_en:''},{body_en:'x'.repeat(2001)}])assert.throws(()=>render({...draft,...patch},'en'));
});
const browserSource=readFileSync(new URL('../email-unsubscribe-site/app.js',import.meta.url),'utf8');
function runPage(hash,ok=true){
 const nodes={};let posted=0,options=null,replaced=null;
 const document={documentElement:{lang:'en'},title:'',getElementById(id){return nodes[id]??={textContent:'',disabled:true,addEventListener(type,cb){this.cb=cb}}}};
 const location={hash,pathname:'/'};
 const history={replaceState(_state,_title,path){replaced=path}};
 const fetch=async (_url,opts)=>{posted++;options=opts;return {ok,json:async()=>({ok,status:'request_processed'})}};
 vm.runInNewContext(browserSource,{document,location,history,fetch,URLSearchParams});
 return {nodes,document,replaced,calls:()=>posted,options:()=>options};
}
test('browser page requires explicit action; no credentials, duplicate click or leaked fragment',async()=>{
 const invalid=runPage('#token=invalid');
 assert.ok(invalid.nodes.confirm.disabled&&invalid.calls()===0);
 const valid=runPage('#token='+'a'.repeat(64)+'&lang=es');
 assert.ok(valid.calls()===0&&valid.replaced==='/'&&!valid.nodes.confirm.disabled);
 assert.ok(valid.document.documentElement.lang==='es'&&valid.nodes.heading.textContent.includes('Cancelar'));
 await valid.nodes.confirm.cb();
 assert.ok(valid.calls()===1&&valid.options().method==='POST'&&valid.options().credentials==='omit');
 assert.equal(JSON.parse(valid.options().body).token,'a'.repeat(64));
 await valid.nodes.confirm.cb();
 assert.ok(valid.calls()===1&&valid.nodes.confirm.disabled);
 assert.ok(valid.nodes.result.textContent.includes('Solicitud procesada'));
 const failed=runPage('#token='+'b'.repeat(64),false);
 await failed.nodes.confirm.cb();
 assert.ok(failed.nodes.result.textContent.includes('could not be confirmed'));
});

const ownerSource=readFileSync(new URL('../supabase/functions/communication-branded-owner/template.ts',import.meta.url),'utf8');
const ownerCompiled=ts.transpileModule(ownerSource,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {renderBrandedOwnerEmail:renderOwner,validMailingAddress}=await import('data:text/javascript;base64,'+Buffer.from(ownerCompiled).toString('base64'));
test('owner email renderer requires authorized footer shape and scoped capability',()=>{
 const address='123 Fictional Test Avenue, Test City, TX 00000',token='a'.repeat(64);
 const en=renderOwner(draft,'en',address,token),es=renderOwner(draft,'es',address,token);
 assert.ok(en.subject.startsWith('[SOLAPATH TEST] ')&&!/[\r\n]/.test(en.subject));
 assert.ok(es.subject.startsWith('[PRUEBA SOLAPATH] '));
 assert.ok(en.html.includes('&lt;script&gt;')&&!en.html.includes('<script>'));
 assert.ok(en.html.includes('PRIVATE OWNER-ONLY TEST')&&es.html.includes('PRUEBA PRIVADA DEL PROPIETARIO'));
 assert.ok(en.html.includes('href="https://solapath-unsubscribe-test.vercel.app/#token='+token+'&amp;lang=en"'));
 assert.ok(es.text.includes('#token='+token+'&lang=es'));
 assert.ok(en.html.includes(address)&&en.text.includes(address));
 assert.ok(en.html.includes('href="https://solapath.app/privacy/"'));
 for(const a of ['','placeholder 1234567890','<script>1234567890','123\n456 Fake Street','No numeric identifier here']){
  assert.equal(validMailingAddress(a),false);
  assert.throws(()=>renderOwner(draft,'en',a,token));
 }
 assert.throws(()=>renderOwner(draft,'en',address,'x'));
});
