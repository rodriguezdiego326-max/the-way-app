// Disposable fixtures only. Hosted policy changes require separate review.
import {readFileSync} from 'node:fs';
export const openSql=readFileSync(new URL('ask-history-start.sql',import.meta.url),'utf8');
export const writePermissions=`
  grant insert(id,user_id,title,intent,language),update(archived_at),delete on public.ask_conversations to authenticated;
  grant insert(user_id,conversation_id,role,body,structured_payload,response_language) on public.ask_messages to authenticated;
  create policy local_chat_create on public.ask_conversations for insert to authenticated
    with check (user_id=(select private.staging_export_actor()));
  create policy local_chat_hide on public.ask_conversations for update to authenticated
    using (user_id=(select private.staging_export_actor())) with check(user_id=(select private.staging_export_actor()));
  create policy local_chat_remove on public.ask_conversations for delete to authenticated
    using (user_id=(select private.staging_export_actor()));
  create policy local_message_create on public.ask_messages for insert to authenticated
    with check (user_id=(select private.staging_export_actor()) and exists (
     select from public.ask_conversations c where c.id=conversation_id and c.user_id=ask_messages.user_id and c.archived_at is null));
`;

// Ask runs in a separate ephemeral stack from the export fixture.
// Use the same reviewed helper as the export database, down to its source hash.
const helper=readFileSync(new URL('../staging-export/schema-access.sql',import.meta.url),'utf8')
 .match(/^CREATE FUNCTION private\.staging_export_actor\(\) RETURNS uuid[\s\S]*?^GRANT EXECUTE ON FUNCTION private\.staging_export_actor\(\) TO authenticated;/m)[0];
export const chatFixture=`
 ${helper}
 create table public.ask_conversations(
  id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,intent text not null,language text not null,created_at timestamptz default now(),
  updated_at timestamptz default now(),archived_at timestamptz,unique(id,user_id));
 create table public.ask_messages(
  id uuid primary key default gen_random_uuid(),user_id uuid not null,conversation_id uuid not null,
  role text not null,body text not null,created_at timestamptz default now(),structured_payload jsonb,response_language text,
  foreign key(conversation_id,user_id) references public.ask_conversations(id,user_id) on delete cascade);
 alter table public.ask_conversations enable row level security;
 alter table public.ask_messages enable row level security;
 revoke all on public.ask_conversations,public.ask_messages from public,anon,authenticated,service_role;
 grant select on public.ask_conversations,public.ask_messages to authenticated;
 create policy local_chat_read on public.ask_conversations for select to authenticated using(user_id=(select private.staging_export_actor()));
 create policy local_message_read on public.ask_messages for select to authenticated using(user_id=(select private.staging_export_actor()));
 ${writePermissions}
 ${openSql}
`;
