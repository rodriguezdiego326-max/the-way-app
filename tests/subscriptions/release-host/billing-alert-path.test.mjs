// Only synthetic input. Run the unchanged watch decision in a disposable
// Postgres instance, then decode the same shape as a single hosted response.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {readBillingAlert} from './read-billing-alert.mjs';

const script=fileURLToPath(new URL('check-staging-alerts.mjs',import.meta.url));
const query=(...args)=>execFileSync(process.execPath,[script,...args],{encoding:'utf8'});
function readOne(output){
 const tag='untrusted-data-abc123';
 const result='<'+tag+'>\n'+JSON.stringify([{staging_subscription_alert:output}])+'\n</'+tag+'>';
 return readBillingAlert({content:[{type:'text',text:JSON.stringify({result})}]});
}
test('all 16 pinned watch decisions reach the decoder and a later clean check can clear the alert',async()=>{
 const db=new PGlite();
 try {
  const summary=query(),drill=query('--synthetic-responses');
  for(const sql of [summary,drill]){
   assert.match(sql,/^begin read only;[\s\S]+rollback;\s*$/);
   assert.doesNotMatch(sql,/billing_candidate\.|\b(?:insert|alter|drop|update|delete|create)\b/i);
  }
  const [,report]=await db.exec(summary);
  assert.deepEqual(report.rows,[{checks:16,failures:[]}]);
  const [,cases]=await db.exec(drill);
  const decisions=new Map();
  for(const {name,expected,output} of cases.rows){
   const alert=readOne(output);
   assert.deepEqual(alert.issue_codes,expected,name);
   assert.equal(alert.state,expected.length?'ALERT':'QUIET',name);
   decisions.set(name,alert);
  }
  assert.equal(decisions.size,16);
  const cycle=['baseline','refresh','refresh_lease','baseline'].map((name,i)=>
   readOne({...decisions.get(name),checked_at:new Date(Date.UTC(2026,11,18,18+i)).toISOString()}));
  assert.deepEqual(cycle.map(a=>a.issue_codes),[[],['REFRESH_JOBS_READY'],['REFRESH_LEASE_EXPIRED'],[]]);
  assert.equal(cycle.at(-1).state,'QUIET');
  assert.throws(()=>readOne({...cycle[2],state:'QUIET',issue_codes:[]}),/contradictory quiet/);
 } finally {await db.close()}
});
