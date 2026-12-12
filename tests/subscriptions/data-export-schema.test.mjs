// Source-locked local PostgreSQL schema only; no hosted RLS or Auth claim.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openFixture,manifest,read,sha256} from './isolated-ledger-fixture.mjs';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {sqlStatements} from '../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {ownership} from './data-export-fixture.mjs';

test('all export ownership fields exist in the assembled real schema; the five old filters do not',async()=>{
 const db=await openFixture();
 try{
  await db.exec(buildDeletionExtension({withTranslation:true}).sql);
  // The minimal deletion fixture omits family_prayers. Install only its real
  // pinned CREATE TABLE locally, not the historical permissive policies.
  const familyPath='supabase/migrations/20260818042340_phase4_family_schema.sql';
  const source=manifest.sources.find(s=>s.path===familyPath);
  assert.ok(source);
  const family=read('../../'+familyPath);assert.equal(sha256(family),source.sha256);
  const prayers=sqlStatements(family).filter(s=>/^CREATE TABLE family_prayers\s*\(/.test(s.text));
  assert.equal(prayers.length,1);await db.exec(prayers[0].text);
  const {rows}=await db.query("select table_name,column_name,data_type from information_schema.columns where table_schema='public'");
  for(const [table,column] of Object.entries(ownership)){
   assert.ok(rows.some(r=>r.table_name===table&&r.column_name===column&&r.data_type==='uuid'),table+' ownership');
   assert.ok(rows.some(r=>r.table_name===table&&r.column_name==='id'&&r.data_type==='uuid'),table+' stable order');
  }
  for(const table of ['family_members','family_walks','family_prayers','reach_people','reach_conversations']){
   assert.ok(!rows.some(r=>r.table_name===table&&r.column_name==='profile_id'),table+' invalid legacy filter');
  }
 }finally{await db.close();}
});
