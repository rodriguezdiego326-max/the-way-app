-- Draft-only communications foundation. No delivery or publication endpoint,
-- cron job, provider credentials, recipient exports or outbound network calls.
create table private.communication_drafts (
 id uuid primary key,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 revision integer not null default 1 check(revision>0),
 channel text not null check(channel in ('in_app','email','push')),
 audience text not null check(audience in ('all','en','es')),
 title_en text not null check(char_length(title_en) between 1 and 120 and btrim(title_en)<>''),
 body_en text not null check(char_length(body_en) between 1 and 2000 and btrim(body_en)<>''),
 title_es text not null check(char_length(title_es) between 1 and 120 and btrim(title_es)<>''),
 body_es text not null check(char_length(body_es) between 1 and 2000 and btrim(body_es)<>''),
 archived boolean not null default false
);
alter table private.communication_drafts enable row level security;
revoke all on private.communication_drafts from public,anon,authenticated,service_role;

create function public.communication_draft_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_app_owner();
 return coalesce((select jsonb_agg(to_jsonb(d) - 'created_by' order by d.updated_at desc,d.id)
 from (select * from private.communication_drafts where not archived order by updated_at desc,id limit 50)d),'[]'::jsonb);
end;
$$;

create function public.communication_audience_preview(p_audience text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare n bigint;
begin
 perform private.require_app_owner();
 if p_audience is null or p_audience not in ('all','en','es') then raise exception 'invalid_audience' using errcode='22023'; end if;
 select count(*) into n from public.profiles p
 where p.onboarding_completed is true and (p_audience='all' or p.app_language=p_audience);
 return jsonb_build_object('audience',p_audience,'completed_profiles',n,'delivery_enabled',false);
end;
$$;

create function public.communication_draft_save(p_id uuid,p_revision integer,p_channel text,p_audience text,p_title_en text,p_body_en text,p_title_es text,p_body_es text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.communication_drafts%rowtype;
begin
 perform private.require_app_owner();
 if p_id is null or p_revision is null or p_revision<0 or p_channel is null or p_channel not in ('in_app','email','push') or p_audience is null or p_audience not in ('all','en','es')
 or p_title_en is null or char_length(btrim(p_title_en)) not between 1 and 120
 or p_title_es is null or char_length(btrim(p_title_es)) not between 1 and 120
 or p_body_en is null or char_length(btrim(p_body_en)) not between 1 and 2000
 or p_body_es is null or char_length(btrim(p_body_es)) not between 1 and 2000
 then raise exception 'invalid_draft' using errcode='22023'; end if;
 if p_revision=0 then
  insert into private.communication_drafts(id,created_by,channel,audience,title_en,body_en,title_es,body_es)
  values(p_id,auth.uid(),p_channel,p_audience,btrim(p_title_en),btrim(p_body_en),btrim(p_title_es),btrim(p_body_es))
  on conflict(id) do nothing returning * into d;
 else
  update private.communication_drafts set channel=p_channel,audience=p_audience,title_en=btrim(p_title_en),body_en=btrim(p_body_en),title_es=btrim(p_title_es),body_es=btrim(p_body_es),revision=revision+1,updated_at=now()
  where id=p_id and revision=p_revision and not archived returning * into d;
 end if;
 if d.id is null then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 return to_jsonb(d)-'created_by';
end;
$$;
create function public.communication_draft_archive(p_id uuid,p_revision integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.require_app_owner();
 update private.communication_drafts set archived=true,revision=revision+1,updated_at=now()
 where id=p_id and revision=p_revision and not archived;
 if not found then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 return true;
end;
$$;
revoke all on function public.communication_draft_list(),public.communication_audience_preview(text),public.communication_draft_save(uuid,integer,text,text,text,text,text,text),public.communication_draft_archive(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.communication_draft_list(),public.communication_audience_preview(text),public.communication_draft_save(uuid,integer,text,text,text,text,text,text),public.communication_draft_archive(uuid,integer) to authenticated;
