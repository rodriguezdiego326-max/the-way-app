import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {historical,reconcile} from './us-launch-catalog.mjs';
const sample=historical[0];
test('specification matches four recorded US product IDs, one observed price and three gaps',()=>{
 assert.deepEqual(reconcile().map(r=>[r.appleId,r.approvedUSD,r.state]),[
  ['6840272143','5.99','price_match'],['6840272973','49.99','missing'],
  ['6840273137','9.99','missing'],['6840273488','89.99','missing']]);
 assert.equal(sample.customerEligibilityVerified,false);
});
test('no evidence gives no verified price',()=>assert.ok(reconcile([]).every(x=>x.state==='missing')));
test('wrong storefront or currency cannot qualify',()=>{
 for(const fields of [{storefront:'Canada'},{currency:'CAD'}])
  assert.equal(reconcile([{...sample,...fields}])[0].state,'wrong_storefront');
});
test('month amount cannot qualify for an annual product',()=>{
 assert.equal(reconcile([{...sample,productId:reconcile()[1].productId}])[1].state,'price_difference');
});
test('reject duplicate samples, unlisted products and crossed plan tiers',()=>{
 assert.throws(()=>reconcile([sample,sample]));
 assert.throws(()=>reconcile([{...sample,productId:'other'}]));
 const products=JSON.parse(readFileSync(new URL('../evidence/APPLE-LAUNCH-READBACK-2026-12-15.json',import.meta.url))).products;
 products[0].level=1;
 assert.throws(()=>reconcile([],products));
});
test('both listing drafts explain separate consent to share and avoid price and exclusive REACH claims',()=>{
 const listing=JSON.parse(readFileSync(new URL('../app-store-listing.draft.json',import.meta.url)));
 assert.match(listing['en-US'].description,/eligibility review for both adults and a separate invitation/);
 assert.match(listing['es-MX'].description,/ambos adultos.*revisión de elegibilidad.*invitación aparte/);
 assert.doesNotMatch(JSON.stringify(listing),/\$\d|REACH|ALCANCE/);
});

const catalog=()=>JSON.parse(readFileSync(new URL('../evidence/APPLE-LAUNCH-READBACK-2026-12-15.json',import.meta.url))).products;
test('a reordered list is fine, crossed IDs with matching links are not',()=>{
 const products=catalog().reverse();
 assert.deepEqual(reconcile([sample],products),reconcile().reverse());
 for(const key of ['appleId','url'])[products[0][key],products[1][key]]=[products[1][key],products[0][key]];
 assert.throws(()=>reconcile([sample],products),/product mapping/);
});
test('reject a price attributed to another Apple ID',()=>{
 const [monthly,annual]=catalog();
 assert.equal(reconcile([{...sample,appleId:monthly.appleId}])[0].state,'price_match');
 assert.throws(()=>reconcile([{...sample,appleId:annual.appleId}]),/ambiguous/);
});
test('a link to another product or app cannot support a price review',()=>{
 const products=catalog();
 for(const url of [products[1].url,products[0].url.replace('6803636196','6845691284'),null]){
  assert.throws(()=>reconcile([sample],[{...products[0],url},...products.slice(1)]),/product mapping/);
 }
});
