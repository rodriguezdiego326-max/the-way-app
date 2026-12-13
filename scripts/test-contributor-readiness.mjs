import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contributorReadiness} from './check-contributor-readiness.mjs';
const ledger=JSON.parse(readFileSync('tests/subscriptions/staging-export/remaining-relation-review-v5.json'));
const sample=()=>JSON.parse(readFileSync('tests/subscriptions/evidence/A17-CONTRIBUTOR-CATALOG-2026-12-13.json'));
test('absent staging tables remain unresolved, never empty completed exports',()=>{
 const r=contributorReadiness(sample(),ledger);assert.equal(r.openCases,4);assert.ok(r.results.every(x=>!x.automaticExportAllowed));
});
test('table existence and a column called author never establish ownership',()=>{
 const c=sample();c.rows.forEach(x=>{x.deployed=true;x.columns=[{name:'author',type:'text'}];});
 assert.ok(contributorReadiness(c,ledger).results.every(x=>x.status==='PROVENANCE_IMPLEMENTATION_REQUIRED'&&!x.automaticExportAllowed));
});
test('wrong project, missing or duplicated tables and inconsistent absence stop review',()=>{
 for(const change of [c=>c.projectRef='production',c=>c.rows.pop(),c=>c.rows[1]=c.rows[0],c=>c.rows[0].columns=[{}],c=>c.readOnly=false]){
  const c=sample();change(c);assert.throws(()=>contributorReadiness(c,ledger));
 }
});
test('source drift or missing contributor disposition stops review',()=>{
 assert.throws(()=>contributorReadiness(sample(),ledger,()=>Buffer.from('changed')));
 const l=structuredClone(ledger);l.referenceAttributionReview=l.referenceAttributionReview.filter(x=>x.relation!=='public.sources');
 assert.throws(()=>contributorReadiness(sample(),l));
});
