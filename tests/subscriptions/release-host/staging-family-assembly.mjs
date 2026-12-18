// Offline generator. It makes no connection, sends no SQL and changes no flags.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
const sha=text=>createHash('sha256').update(text).digest('hex');
function read(name,expected){
 const source=readFileSync(new URL(name+'.sql',import.meta.url),'utf8');
 if(expected&&expected!==sha(source))throw Error('source changed: '+name);
 return sqlStatements(source).map(stmt=>stmt.text);
}
const old=read('staging-family-before','3a0f38e224a6dd5f712a3695788dc3a80dde2c865cce884439f97c2f93ef2e14');
const check=read('family-readiness','429af8dc9cf505b475c3ec126950872b5b516b90a4772add40d31ccf67205128')[2].replace(/;$/,'');
const source=[...read('family-memberships'),...read('feature-adult-review')];
function select(prefix){
 const matches=source.filter(x=>x.startsWith(prefix));
 if(matches.length!==1)throw Error(prefix);
 return matches[0];
}
const replacements=old.map(statement=>{
 const next=select(statement.split('(')[0].replace('or replace ','')+'(');
 if(!check.includes(sha(next.split('$$')[1])))throw Error('unreviewed replacement');
 return next.replace('create function','create or replace function');
});
const baseline=replacements.reduce((s,next,i)=>s.replace(sha(next.split('$$')[1]),sha(old[i].split('$$')[1])),check);
const retirement='billing_candidate.retire_membership_seats';
const additions=[select('create function '+retirement+'('),select('revoke all on function '+retirement+'('),
 select('create trigger billing_retire_membership_seats')];
if(!check.includes(sha(additions[0].split('$$')[1])))throw Error('unreviewed seat retirement');
const removal=['drop trigger billing_retire_membership_seats on public.family_account_memberships restrict;',
 'drop function billing_candidate.retire_membership_seats() restrict;'];
function verify(legacy){
 const expected=legacy?"case when routine='"+retirement+"' then 'missing' else 'matched' end":"'matched'";
 return `select count(*),count(*) filter(where result is distinct from ${expected})
 into total,issues from (${legacy?baseline:check}) report;
 if total<>22 or issues<>0 then raise exception 'unexpected Family definitions or permissions'; end if;
 select count(*), count(*) filter(where tgname='billing_retire_membership_seats' and tgenabled='O'
  and tgfoid=to_regprocedure('billing_candidate.retire_membership_seats()')
  and tgtype=25 and tgqual is null and tgnargs=0
  and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
    where a.attrelid=tgrelid and a.attnum=any(tgattr))=array['family_profile_id','id','profile_id','role'])
 into total,issues from pg_trigger where tgrelid='public.family_account_memberships'::regclass and not tgisinternal;
 if total<>${legacy?0:1} or issues<>${legacy?0:1} then raise exception 'unexpected Family trigger'; end if;`;
}
export function assembleFamily(direction){
 if(!['forward','rollback'].includes(direction))throw Error('expected forward or rollback');
 const forward=direction==='forward';
 const edits=forward?[...replacements,...additions]:[...removal,...old];
 if(edits.some(x=>x.includes('$edit$')||x.includes('$family$')))throw Error('unexpected delimiter');
 return `-- Separate Staging V2 rehearsal. Never run on a production project.
do $family$
declare total integer; issues integer; path text:=current_setting('search_path'); timeout_value text:=current_setting('lock_timeout');
begin
 perform set_config('search_path','pg_catalog',true);
 perform set_config('lock_timeout','2s',true);
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'alignment busy'; end if;
 lock table billing_candidate.purchase_binding_config,billing_candidate.grace_config,
  billing_candidate.feature_enforcement_config,billing_candidate.customer_sandbox_window,
  billing_candidate.refresh_jobs,billing_candidate.notification_inbox in share mode nowait;
 lock table public.family_account_memberships,billing_candidate.family_seats in share row exclusive mode nowait;
 if (select count(*) from billing_candidate.purchase_binding_config where singleton and not enabled)<>1
 or (select count(*) from billing_candidate.grace_config where singleton and not enabled)<>1
 or (select count(*) from billing_candidate.feature_enforcement_config where singleton and not enabled)<>1
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 or exists(select from billing_candidate.family_seats where state<>'revoked')
 then raise exception 'controls, queues or seats not idle'; end if;
 ${verify(forward)}
 ${edits.map(s=>'execute $edit$'+s+'$edit$;').join('\n ')}
 ${verify(!forward)}
 perform set_config('search_path',path,true);
 perform set_config('lock_timeout',timeout_value,true);
end;
$family$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assembleFamily(process.argv[2]));
