// Offline generator. Prints one transactional DO block, never connects to a service.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
const installed={
 enqueue_refresh_jobs:'04d4ee0a555050f5eed113dfb791260212f9577e1b3260855fd4c736b125505d',
 plan_purchaser_refresh:'59001b4b0a2b052a4d6ade5c0a07d9c7bb750292ba7775284923699a92a0b498',
 purchaser_refresh_state:'72d909e1a4943be14eb1676c0182de4dee5f659790121bcf9cd56ed6d0c13f57',
 record_grace_observation:'8834989b1dd9c88672d8711933692757df81929f1d4abe70608896d7c01e859a',
 record_observation:'7e6523956a9a4743064b7affe093760c38bf9d80b715f6b853be4aeb41a69a64',
 resolve_purchaser:'0026bae030971d1d75e58ae4d7a7f0d42e7231d3e22fda90fd6711e9fb87427b'
};
const helpers={
 is_newer_than_revocation:'text,text,timestamptz',
 coverage_deadline:'billing_candidate.observations',
 refresh_due_at:'billing_candidate.observations',
 snapshot_state:'billing_candidate.observations'
};
const order=['is_newer_than_revocation','coverage_deadline','refresh_due_at','snapshot_state',
 'record_observation','record_grace_observation','purchaser_refresh_state','resolve_purchaser',
 'plan_purchaser_refresh','enqueue_refresh_jobs'];
const target='d0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b';
const ddlName=/^create (?:or replace )?function billing_candidate\.([a-z_]+)\(/i;
const prior=sqlStatements(read('staging-ledger-before.sql')).map(s=>s.text);
const check=sqlStatements(read('ledger-readiness.sql'))[2].text.replace(/;$/,'');
const priorQuery=Object.entries(installed).reduce((query,[name,hash])=>{
 const pattern=new RegExp("(\\('"+name+"', '[^']+',\\s*')[a-f0-9]{64}(')");
 if(!pattern.test(query))throw Error(name);
 return query.replace(pattern,(_,a,b)=>a+hash+b);
},check);

function replacements(){
 const selected=new Map();
 for(const file of ['entitlement-storage','entitlement-refresh-planning','entitlement-refresh-queue','billing-grace-ledger']){
  for(const {text} of sqlStatements(read('../'+file+'.sql'))){
   const name=text.match(ddlName)?.[1];
   if(order.includes(name))selected.set(name,text);
  }
 }
 return order.flatMap(name=>{
  const statement=selected.get(name);
  if(!statement||!check.includes(sha(statement.split('$$')[1])))throw Error('unqualified body: '+name);
  if(!Object.hasOwn(helpers,name))return [statement.replace(/^create function/i,'create or replace function')];
  return [statement.replace(/^create or replace function/i,'create function'),
   'revoke all on function billing_candidate.'+name+'('+helpers[name]+') from public,anon,authenticated,service_role;'];
 });
}

function rollback(){
 if(prior.length!==6)throw Error('baseline count');
 for(const statement of prior){
  const name=statement.match(ddlName)?.[1];
  if(!Object.hasOwn(installed,name)||sha(statement.split('$function$')[1])!==installed[name])throw Error('unexpected baseline');
 }
 return [...prior,...Object.keys(helpers).reverse().map(name=>
  'drop function billing_candidate.'+name+'('+helpers[name]+') restrict;')];
}

// Verify every signature and grant in the same transaction as the change.
// Missing helpers are expected only on the old side. Extra overloads always fail.
function verify(legacy){
 const expected=legacy?"case when routine in ('"+Object.keys(helpers).join("','")+"') then 'missing' else 'matched' end":"'matched'";
 return `select count(*),count(*) filter(where result is distinct from ${expected})
 into total,problems from (${legacy?priorQuery:check}) inspected;
 if total<>16 or problems<>0 then raise exception 'unexpected ${legacy?'baseline':'candidate'} ledger definitions'; end if;`;
}

export function assemble(direction){
 if(!['forward','rollback'].includes(direction))throw Error('expected forward or rollback');
 const forward=direction==='forward';
 const edits=(forward?replacements():rollback()).map(stmt=>{
  if(stmt.includes('$ddl$')||stmt.includes('$ledger$'))throw Error('delimiter');
  return 'execute $ddl$'+stmt+'$ddl$;';
 }).join('\n ');
 return `-- SOLAPATH Staging V2 only. No checkout, activation, queue work or user writes.
do $ledger$
declare total integer; problems integer; previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
 perform set_config('search_path','pg_catalog',true);
 perform set_config('lock_timeout','2s',true);
 if (${"select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r'"}) is distinct from '${target}'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'ledger alignment busy'; end if;
 lock table billing_candidate.purchase_binding_config,billing_candidate.grace_config,
  billing_candidate.feature_enforcement_config,billing_candidate.customer_sandbox_window,
  billing_candidate.refresh_jobs,billing_candidate.notification_inbox in share mode nowait;
 if (select count(*) from billing_candidate.purchase_binding_config where singleton and not enabled)<>1
 or (select count(*) from billing_candidate.grace_config where singleton and not enabled)<>1
 or (select count(*) from billing_candidate.feature_enforcement_config where singleton and not enabled)<>1
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 then raise exception 'controls or queues not idle'; end if;
 ${verify(forward)}
 ${edits}
 ${verify(!forward)}
 perform set_config('search_path',previous_path,true);
 perform set_config('lock_timeout',previous_timeout,true);
end;
$ledger$;\n`;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assemble(process.argv[2]));
