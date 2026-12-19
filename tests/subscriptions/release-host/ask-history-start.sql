-- Release candidate module for isolated qualification. No new table rights.
-- Requires the account-bound chat policies and column grants on both tables.
create function public.start_ask_chat_v1(
 p_account uuid,p_chat uuid,p_question text,p_intent text,p_language text
) returns jsonb language plpgsql volatile security invoker set search_path='' as $chat$
declare
 actor uuid:=auth.uid();
 created uuid;
 saved uuid;
begin
 if actor is null or actor is distinct from p_account or p_chat is null
  or p_question is null or p_question !~ '[^[:space:]]'
  or p_language is null or p_language not in ('en','es')
  or p_intent is null or p_intent not in ('passage','theology','life','prayer','doubts','child','evangelism')
 then raise exception 'chat_start_unavailable'; end if;
 insert into public.ask_conversations(id,user_id,title,intent,language)
 values(p_chat,actor,p_question,p_intent,p_language)
 returning id into strict created;
 if created is distinct from p_chat then raise exception 'chat_start_unavailable'; end if;
 insert into public.ask_messages(conversation_id,user_id,role,body)
 values(created,actor,'user',p_question)
 returning id into strict saved;
 if saved is null then raise exception 'chat_start_unavailable'; end if;
 return jsonb_build_object('chat',created,'message',saved,'account',actor);
end;
$chat$;
revoke all on function public.start_ask_chat_v1(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.start_ask_chat_v1(uuid,uuid,text,text,text) to authenticated;
