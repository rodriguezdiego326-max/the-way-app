// Emit SQL for review only. No network access, usage writes or activation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {assembleAsk} from './staging-ask-assembly.mjs';

function pinned(name,hash){
 const raw=readFileSync(new URL(name,import.meta.url),'utf8');
 if(createHash('sha256').update(raw).digest('hex')!==hash)throw Error('unreviewed source '+name);
 return sqlStatements(raw).map(s=>s.text);
}
const foundation=pinned('ask-readiness.sql','143619a485ada7dbdf14f383b37dcf65403b9c22f53083dd16a3cf4875dd2e7e')[2];
const readers=pinned('ask-allowance-readiness.sql','c8fa4d8b3876d5e147fa613cd205d1eb12aee5ec64894091630dd94ab88a3570')[2];
const install=pinned('ask-allowance.sql','0ae055afe444340c0355e15144e36b3458e776a24280629b5b0a24255beb2a0f');
const remove=[
 'drop function public.billing_session_ask_allowance(uuid,uuid,boolean) restrict;',
 'drop function billing_candidate.session_ask_allowance(uuid,uuid,boolean) restrict;'
];
function requireState(report,size,state){
 return `select count(*),count(*) filter(where result is distinct from '${state}')
 into total,bad from (${report.replace(/;$/,'')}) r;
 if total<>${size} or bad<>0 then raise exception 'expected ${size} ${state} routines'; end if;`;
}
export function assembleAllowance(direction){
 if(!['forward','rollback'].includes(direction))throw Error('expected forward or rollback');
 const forward=direction==='forward';
 const base=assembleAsk('forward');
 const start=base.indexOf(' perform set_config(');
 const end=base.indexOf(' select count(*),count(*) filter',start);
 const guard=base.slice(start,end);
 if(start<0||end<0||!guard.includes('unexpected staging fingerprint')||!guard.includes('controls or queues not idle'))
  throw Error('missing staging guards');
 const edits=(forward?install:remove).map(sql=>'execute $ddl$'+sql+'$ddl$;').join('\n ');
 return `-- Staging V2 only. Changes only the two optional reader functions.
do $balance$
declare total integer; bad integer;
 previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
${guard}
 ${requireState(foundation,11,'matched')}
 ${requireState(readers,2,forward?'missing':'matched')}
 ${edits}
 ${requireState(readers,2,forward?'matched':'missing')}
 ${requireState(foundation,11,'matched')}
 perform set_config('search_path',previous_path,true);
 perform set_config('lock_timeout',previous_timeout,true);
end;
$balance$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assembleAllowance(process.argv[2]));
