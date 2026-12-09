import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const b=await build({entryPoints:[fileURLToPath(new URL('./release-host/commercial-reader-policy.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {resolveCommercialTranslation:resolve,buildCommercialChapterUrl:url,clearedCommercialTranslations}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const fixture={code:'WEB',providerCode:'web',providerEdition:'fixture edition only',commercial:true,territories:['US']};
test('empty clearance cannot grant access even for familiar translations',()=>{
 for(const code of ['WEB','KJV','ESV','NASB','NBLA'])assert.equal(resolve(code,'US',clearedCommercialTranslations),null);
});
test('explicit clearance must match edition and territory; ambiguous entries denied',()=>{
 assert.deepEqual(resolve('web','US',[fixture]),fixture);
 for(const country of ['GB','',null,'us'])assert.equal(resolve('WEB',country,[fixture]),null);
 for(const rows of [[{...fixture,commercial:false}],[{...fixture,providerEdition:''}],[{...fixture,providerCode:'web&translation=esv'}],[fixture,fixture]])assert.equal(resolve('WEB','US',rows),null);
});
test('chapter requests remain on the allowed provider and reject parameter injection',()=>{
 const u=url('1 John','3',fixture);assert.equal(u.origin,'https://bible-api.com');assert.equal(u.searchParams.get('translation'),'web');
 for(const [book,chapter] of [['John?translation=esv','3'],['https://evil.test','3'],['John','0'],['John','151'],['John','3&translation=esv']])assert.equal(url(book,chapter,fixture),null);
});
