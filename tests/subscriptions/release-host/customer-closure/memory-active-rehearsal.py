# Generates a transaction-only synthetic rehearsal; never connects to a database.
# Use only in a disposable environment or explicitly authorized rollback rehearsal.
from pathlib import Path
from uuid import uuid4
root=Path(__file__).resolve().parent
paired=(root/'session.sql').read_text()
candidate=(root/'memory-active.sql').read_text()
a,b,s,t,u,attempt=[str(uuid4()) for _ in range(6)]
pinned_table=paired[paired.index('create schema account_closure;'):paired.index('-- Check after the write')]
pinned_bridge=paired[paired.index('do $check$'):].strip()
out=["""begin;
set local lock_timeout='1s';
set local statement_timeout='15s';
do $pre$ begin
 if to_regnamespace('account_closure') is not null or to_regprocedure('public.my_memory_retrieval_allowed_v1()') is not null or to_regprocedure('private.memory_retrieval_allowed_v1()') is not null then raise exception 'candidate already installed'; end if;
 if exists(select from pg_trigger where not tgisinternal and tgrelid in ('auth.users'::regclass,'auth.sessions'::regclass,'public.profiles'::regclass)) then raise exception 'unexpected fixture trigger'; end if;
 if not has_schema_privilege('authenticated','private','USAGE') or has_schema_privilege('anon','private','USAGE') then raise exception 'unexpected private schema ACL'; end if;
end $pre$;
create temp table memory_check(label text primary key) on commit drop;
grant select,insert on memory_check to authenticated;
""",f"""do $collision$ begin
 if exists(select from auth.users where id in ('{a}','{b}')) or exists(select from auth.sessions where id in ('{s}','{t}','{u}')) then raise exception 'fixture collision'; end if;
end $collision$;
insert into auth.users(id,aud,role) values ('{a}','authenticated','authenticated'),('{b}','authenticated','authenticated');
insert into public.profiles(id,memory_enabled,ai_processing_consent,ai_processing_consent_version,ai_processing_consent_at)
 values ('{a}',true,true,'2026-11-05-v1',now()),('{b}',true,true,'2026-11-05-v1',now());
insert into auth.sessions(id,user_id,not_after) values ('{s}','{a}',null),('{t}','{b}',null),('{u}','{a}',null);
""",candidate,pinned_table,pinned_bridge,"""
do $acl$ begin
 if exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where (n.nspname,p.proname) in (('public','my_memory_retrieval_allowed_v1'),('private','memory_retrieval_allowed_v1'))
   and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE') or not has_function_privilege('authenticated',p.oid,'EXECUTE') or p.pronargs<>0 or p.provolatile<>'s' or p.proconfig<>array['search_path=""'] or p.prosecdef<>(n.nspname='private'))) then raise exception 'ACL or function shape mismatch'; end if;
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname,p.proname) in (('public','my_memory_retrieval_allowed_v1'),('private','memory_retrieval_allowed_v1')))<>2 then raise exception 'function missing'; end if;
 insert into memory_check values ('exact no-argument ACLs and invoker/definer boundary');
end $acl$;
"""]
def test(label,actor,sid,want):
 import json
 claims={"role":"authenticated"}
 if actor is not None:claims["sub"]=actor
 if sid is not None:claims["session_id"]=sid
 raw=json.dumps(claims,separators=(',',':'))
 out.append(f"""set local role authenticated;
do $check$ begin
 perform set_config('request.jwt.claims','{raw}',true);
 perform set_config('request.jwt.claim.sub','{actor or ''}',true);
 if public.my_memory_retrieval_allowed_v1() is distinct from {str(want).lower()} then raise exception 'failed: {label}'; end if;
 insert into memory_check values ('{label}');
end $check$;
reset role;""")
test('active consented A',a,s,True)
test('active consented B',b,t,True)
test('different valid A login',a,u,True)
test('peer session ID with A subject',a,t,False)
test('missing session',a,None,False)
test('malformed session',a,'not-a-uuid',False)
test('missing subject',None,s,False)
out.append(f"update auth.sessions set not_after=statement_timestamp()-interval '1 second' where id='{s}' and user_id='{a}';")
test('expired A session',a,s,False)
test('A second login remains active',a,u,True)
out.append(f"update auth.sessions set not_after=null where id='{s}' and user_id='{a}';update public.profiles set memory_enabled=false where id='{a}';")
test('Memory disabled',a,s,False)
test('peer unaffected',b,t,True)
out.append(f"update public.profiles set memory_enabled=true,ai_processing_consent=false,ai_processing_consent_version=null,ai_processing_consent_at=null where id='{a}';")
test('consent withdrawn',a,s,False)
out.append(f"update public.profiles set ai_processing_consent=true,ai_processing_consent_version='old',ai_processing_consent_at=now() where id='{a}';")
test('stale consent version',a,s,False)
out.append(f"update public.profiles set ai_processing_consent_version='2026-11-05-v1' where id='{a}'; insert into account_closure.in_flight values ('{a}','{attempt}',now()+interval '60 seconds');")
test('active closure lease denied',a,s,False)
test('active closure lease blocks second login',a,u,False)
test('peer remains active during closure',b,t,True)
out.append(f"update account_closure.in_flight set expires_at=now()-interval '1 second' where account_id='{a}';")
test('elapsed lease with profile intact',a,s,True)
out.append(f"insert into account_closure.pending_auth values ('{a}');")
test('pending Auth blocks even elapsed lease',a,s,False)
test('pending Auth blocks second login',a,u,False)
out.append(f"delete from account_closure.pending_auth where account_id='{a}'; delete from public.profiles where id='{a}';")
test('missing profile',a,s,False)
test('survivor after profile deletion',b,t,True)
out.append(f"delete from auth.sessions where id='{t}' and user_id='{b}';")
test('ended B session',b,t,False)
out.append("select count(*) passes,array_agg(label order by label) as checks from memory_check; rollback;")
print('\n'.join(out))
