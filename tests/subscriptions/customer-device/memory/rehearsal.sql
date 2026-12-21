begin;
set local search_path=pg_catalog;
set local lock_timeout='1s';
set local statement_timeout='15s';
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='private.staging_customer_fixture_actor_v1()'::regprocedure) is distinct from 'a9256f6576e579b7a508febf84e53419' or (select md5(prosrc) from pg_proc where oid='private.memory_retrieval_allowed_v1()'::regprocedure) is distinct from '184aac6f0906a710216639355d8e3de3' then raise exception 'fixture or consent predicate drift'; end if;
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b' then raise exception 'not staging'; end if;
 if billing_candidate.release_enabled() is not false or exists(select from billing_candidate.customer_sandbox_window) or (select enabled from billing_candidate.purchase_binding_config where singleton) is not false or (select enabled from billing_candidate.feature_enforcement_config where singleton) is not false or (select enabled from billing_candidate.grace_config where singleton) is not false then raise exception 'flags changed'; end if;
 if not (select relrowsecurity from pg_class where oid='public.memories'::regclass) or (select count(*) from pg_policies where schemaname='public' and tablename='memories')<>1 or not exists(select from pg_policies where schemaname='public' and tablename='memories' and policyname='a17_select_memories' and cmd='SELECT' and roles=array['authenticated']::name[] and qual='(user_id = ( SELECT private.staging_export_actor() AS staging_export_actor))') then raise exception 'memory policy drift'; end if;
 if has_table_privilege('authenticated','public.memories','insert,update,delete') or has_any_column_privilege('authenticated','public.memories','insert,update') then raise exception 'existing memory write grants'; end if;
end $guard$;
grant insert(user_id,category,content,source,active,user_confirmed,sensitivity),update(active),delete on public.memories to authenticated;
create policy owner_fixture_insert_memory_v1 on public.memories for insert to authenticated
 with check(user_id=(select private.staging_customer_fixture_actor_v1()) and (select public.my_memory_retrieval_allowed_v1()) and active and user_confirmed and source='user_input' and char_length(content) between 1 and 4000 and content ~ '[^[:space:]]');
create policy owner_fixture_update_memory_v1 on public.memories for update to authenticated
 using(user_id=(select private.staging_customer_fixture_actor_v1()))
 with check(user_id=(select private.staging_customer_fixture_actor_v1()) and (not active or (select public.my_memory_retrieval_allowed_v1())));
create policy owner_fixture_delete_memory_v1 on public.memories for delete to authenticated using(user_id=(select private.staging_customer_fixture_actor_v1()));
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); su uuid:=gen_random_uuid(); ma uuid; mb uuid; changed int; denied boolean; checks int:=0;
begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'solapath-owner-features-'||a::text||'@example.invalid','{"solapath_fixture":"customer-device-qualification-v1"}'),(b,'solapath-owner-features-'||b::text||'@example.invalid','{"solapath_fixture":"customer-device-qualification-v1"}'),(u,'solapath-unmarked-'||u::text||'@example.invalid','{}');
 insert into public.profiles(id,display_name,memory_enabled,ai_processing_consent,ai_processing_consent_version) values(a,'Synthetic A',true,true,'2026-11-05-v1'),(b,'Synthetic B',true,true,'2026-11-05-v1'),(u,'Synthetic U',true,true,'2026-11-05-v1');
 insert into auth.sessions(id,user_id) values(sa,a),(sb,b),(su,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','session_id',sa)::text,true);
 set local role authenticated;
 insert into public.memories(user_id,category,content,source,active,user_confirmed,sensitivity) values(a,'life','Synthetic confirmed','user_input',true,true,'low') returning id into strict ma;
 if ma is null then raise exception 'memory acknowledgment missing'; end if; checks:=checks+1;
 denied:=false;begin insert into public.memories(user_id,category,content,active,user_confirmed) values(b,'life','Synthetic spoof',true,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'peer insertion permitted';end if; checks:=checks+1;
 denied:=false;begin insert into public.memories(user_id,category,content,active,user_confirmed) values(a,'life','Synthetic unconfirmed',true,false);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'unconfirmed insertion permitted';end if; checks:=checks+1;
 denied:=false;begin update public.memories set content='Synthetic edit' where id=ma;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'unapproved content edit permitted';end if; checks:=checks+1;
 update public.memories set active=false where id=ma;get diagnostics changed=row_count;if changed<>1 then raise exception 'deactivate failed';end if; checks:=checks+1;
 update public.memories set active=true where id=ma;get diagnostics changed=row_count;if changed<>1 then raise exception 'reactivate failed';end if; checks:=checks+1;
 reset role;
 update public.profiles set ai_processing_consent=false where id=a;
 set local role authenticated;
 denied:=false;begin insert into public.memories(user_id,category,content,active,user_confirmed) values(a,'life','Synthetic after withdrawal',true,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'withdrawn insertion permitted';end if; checks:=checks+1;
 update public.memories set active=false where id=ma;get diagnostics changed=row_count;if changed<>1 then raise exception 'post withdrawal deactivate failed';end if; checks:=checks+1;
 denied:=false;begin update public.memories set active=true where id=ma;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'withdrawn reactivation permitted';end if; checks:=checks+1;
 reset role;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','session_id',sb)::text,true);set local role authenticated;
 insert into public.memories(user_id,category,content,active,user_confirmed) values(b,'life','Synthetic peer',true,true) returning id into strict mb;
 delete from public.memories where id=ma;get diagnostics changed=row_count;if changed<>0 or exists(select from public.memories where id=ma) then raise exception 'foreign memory exposed';end if;checks:=checks+1;
 reset role;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','session_id',su)::text,true);set local role authenticated;
 denied:=false;begin insert into public.memories(user_id,category,content,active,user_confirmed) values(u,'life','Synthetic unmarked',true,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'unmarked memory write permitted';end if;checks:=checks+1;
 reset role;
 update auth.sessions set not_after=now()-interval '1 second' where id=sa;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','session_id',sa)::text,true);set local role authenticated;
 denied:=false;begin delete from public.memories where id=ma;get diagnostics changed=row_count;denied:=changed=0;exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'ended-session deletion permitted';end if;checks:=checks+1;
 reset role;
 update auth.sessions set not_after=null where id=sa;
 set local role authenticated;
 delete from public.memories where id=ma and user_id=a;get diagnostics changed=row_count;if changed<>1 then raise exception 'own deletion after withdrawal failed';end if;checks:=checks+1;
 reset role;
 if exists(select from public.memories where id=ma) or not exists(select from public.memories where id=mb and user_id=b) then raise exception 'ownership or survivor failure';end if;checks:=checks+1;
 perform set_config('solapath.memory_write_result',jsonb_build_object('checks',checks,'passed',checks=14)::text,true);
end $test$;
select current_setting('solapath.memory_write_result')::jsonb result;
rollback;
