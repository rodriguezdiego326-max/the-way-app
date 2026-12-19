// Compare a bounded automatic observation to one previously generated tracker row.
// Never interpret this comparison as device, signature or payment verification.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {instant,micros} from './track-period-363.mjs';
const time=value=>micros(instant(value));
export function comparePhone(row,phone){
 const unknown={result:'inconclusive'};
 if(!row || !phone || phone.build!==363 || phone.app!=='regular' || phone.automatic!==true ||
   phone.sameAccount!==true || phone.checkoutPaused!==true || !['family','free'].includes(phone.plan) ||
   row.pairing!=='paired_history' || ![0,1,'0','1'].includes(row.expiry_notices))return unknown;
 try{
  const first=time(phone.earliest),last=time(phone.latest),checked=time(row.checked_at);
  const paid=time(row.original_paid_end),deadline=time(row.grace_end);
  const failure=time(row.failure_seen);
  if(first>last || last>checked || paid>=deadline || failure>=deadline || first<failure)return unknown;
  let from,until,expected='family';
  switch(row.device_comparison){
   case 'compare_family_in_grace':
    if(Number(row.expiry_notices)!==0)return unknown;
    from=paid>failure?paid:failure;until=deadline;break;
   case 'compare_free_at_deadline':
    expected='free';from=deadline;until=null;break;
   case 'compare_recovery_in_grace':
   case 'compare_late_recovery': {
    const start=time(row.successor_start),signed=time(row.recovery_signed);
    const early=row.device_comparison==='compare_recovery_in_grace';
    if(start<paid || signed<paid || (start<deadline)!==early || (signed<deadline)!==early ||
      (early && Number(row.expiry_notices)!==0))return unknown;
    from=[start,signed,failure,time(row.recovery_seen),time(row.successor_recorded)].reduce((a,b)=>a>b?a:b);
    until=time(row.successor_end);break;
   }
   default:return unknown;
  }
  if(row.expected_automatic_plan!==expected || time(row.compare_from)!==from ||
     (until===null?row.compare_before!==null:time(row.compare_before)!==until) ||
     first<from || (until!==null && checked>=until))return unknown;
  return {result:phone.plan===expected?'matches_observation':'plan_mismatch',
   phase:row.device_comparison,expiryNoticeObserved:Number(row.expiry_notices)===1};
 }catch{return unknown}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const {tracker,phone}=JSON.parse(readFileSync(0,'utf8'));
  const result=comparePhone(tracker,phone);
  console.log(JSON.stringify(result));
  if(result.result!=='matches_observation')process.exitCode=1;
 }catch{
  console.error('Provide one tracker row and one bounded phone observation.');
  process.exitCode=1;
 }
}
