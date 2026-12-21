import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {configuration,stagingWebOptions, CUSTOMER_DEVICE_BRANCH, origin} from '../../../scripts/build-staging-ios.mjs';
import {STAGING_PUBLISHABLE_KEY} from '../../../scripts/run-staging-expired-token-ci.mjs';
import {personalExportOwners,personalExportColumns} from './export-scope.mjs';

const env={CM_BRANCH:CUSTOMER_DEVICE_BRANCH,BUNDLE_ID:'com.rfgforge.solapath.staging',SOLAPATH_STAGING_PROJECT:'axlfbhiedcrefyffmfvs'};
test('customer build is distinct and rejects regular app, prior branch or shared settings',()=>{
 assert.equal(configuration(env,{customerDevice:true}),STAGING_PUBLISHABLE_KEY);
 for(const v of [{...env,BUNDLE_ID:'com.rfgforge.solapath'},{...env,CM_BRANCH:'codex/staging-family-checkout-receipt-recovery'},{...env,VITE_SUPABASE_URL:'https://bad.invalid'}])assert.throws(()=>configuration(v,{customerDevice:true}));
 assert.throws(()=>stagingWebOptions(STAGING_PUBLISHABLE_KEY,'dist',{customerDevice:true,signIn:true}));
});
test('compiled virtual lock is first import, uses separate secure storage, and disables old commerce switches',()=>{
 const opts=stagingWebOptions(STAGING_PUBLISHABLE_KEY,'dist',{customerDevice:true});
 assert.equal(opts.mode,'staging-recovery');assert.equal(opts.envDir,false);assert.equal(opts.define['import.meta.env.VITE_STAGING_FAMILY_EXPIRY_TEST'],'"false"');assert.equal(opts.define['import.meta.env.VITE_STAGING_FAMILY_SANDBOX_CHECKOUT'],'"false"');assert.equal(opts.define['import.meta.env.VITE_SOLAPATH_ACCOUNT_EXPORT'],'"v9"');
 const plugin=opts.plugins[0];assert.match(plugin.transform('import App from "./App"\n',resolve('src/main.tsx')),/^import 'virtual:staging-ios-lock';/);
 assert.match(plugin.transform("const AUTH_PREFIX='solapath_auth_';",resolve('src/lib/secureStorage.ts')),/solapath_staging_customer_auth_/);
 assert(!plugin.transform("const AUTH_PREFIX='solapath_auth_';",resolve('src/lib/secureStorage.ts')).includes('solapath_auth_'));
 const html=plugin.transformIndexHtml.handler('<html><head></head><body></body></html>');assert(html.includes('connect-src \'self\' '+origin));
 const virtual=plugin.load(plugin.resolveId('virtual:staging-ios-lock'));
 assert(virtual.includes('customer-device-qualification-v1'));assert(!virtual.includes('family-expiry-sandbox@example.invalid'));
 const context={fetch:async()=>{throw Error('no network')},XMLHttpRequest:class{open(){}},WebSocket:class{},EventSource:class{},navigator:{sendBeacon(){return true}},open:()=>true};
 runInNewContext(virtual,context);
 assert.throws(()=>new context.XMLHttpRequest().open());assert.throws(()=>new context.WebSocket());assert.throws(()=>new context.EventSource());assert.equal(context.navigator.sendBeacon(),false);assert.equal(context.open(),null);
});
test('ordinary staging configuration is unmodified and never carries fixture marker',()=>{
 const opts=stagingWebOptions(STAGING_PUBLISHABLE_KEY,'dist',{signIn:true});const p=opts.plugins[0];
 assert(p.load(p.resolveId('virtual:staging-ios-lock')).includes('family-expiry-sandbox@example.invalid'));
 assert(!p.load(p.resolveId('virtual:staging-ios-lock')).includes('customer-device-qualification-v1'));
 assert.equal(opts.define['import.meta.env.VITE_STAGING_FAMILY_SANDBOX_CHECKOUT'],'"true"');
});
test('export scope map is exact to pinned native source, including owner and selected columns',()=>{
 const s=readFileSync('src/lib/dataExportPersonal.ts','utf8');const a=s.indexOf('{',s.indexOf('export const PERSONAL_EXPORT_SPECS')),b=s.indexOf('\n};',a)+2;
 const spec=JSON.parse(s.slice(a,b));
 assert.deepEqual(personalExportOwners,Object.fromEntries(Object.entries(spec).map(([k,v])=>[k,v.owner])));
 assert.deepEqual(personalExportColumns,Object.fromEntries(Object.entries(spec).map(([k,v])=>[k,[...new Set([v.key,v.owner,...Object.keys(v.fields)])]])));
});
