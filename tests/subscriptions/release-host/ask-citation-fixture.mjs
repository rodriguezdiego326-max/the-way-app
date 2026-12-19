// Disposable records only. The real clearance list stays empty.
export const testRight={sourceId:'local-reviewed',title:'Catalog fixture',rightsReference:'isolated-test-only',
 commercialAI:true,worldwide:true,expiresAt:'2099-01-01T00:00:00Z'};
export const citationFixture=`
 create table public.library_authors(id text primary key,name text,private_note text);
 create table public.library_sources(id text primary key,title text,source_type text,authority_level integer,
  author_id text references public.library_authors(id),chapter text,section text,verified boolean,
  content_status text,public_domain boolean,copyright_status text,license_type text,private_note text);
 create table public.source_chunks(source_id text references public.library_sources(id),verified boolean,
  doctrine_tags text[],body text);
 alter table public.library_authors enable row level security;
 alter table public.library_sources enable row level security;
 alter table public.source_chunks enable row level security;
 revoke all on public.library_authors,public.library_sources,public.source_chunks from public,anon,authenticated,service_role;
 grant select(id,name) on public.library_authors to service_role;
 grant select(id,title,source_type,authority_level,author_id,chapter,section,verified,
  content_status,public_domain,copyright_status,license_type) on public.library_sources to service_role;
 grant select(source_id,verified,doctrine_tags) on public.source_chunks to service_role;
 insert into public.library_authors values('local-author','Synthetic author','excluded-marker');
 insert into public.library_sources values
 ('local-reviewed','Catalog fixture','scripture',1,'local-author','1',null,true,'verified',true,'public_domain','biblical_text','excluded-marker'),
 ('local-unreviewed','excluded-marker','scripture',1,'local-author','2',null,true,'verified',true,'public_domain','biblical_text','excluded-marker');
 insert into public.source_chunks values
 ('local-reviewed',true,array['soteriology_faith'],'excluded-marker'),
 ('local-unreviewed',true,array['soteriology_faith'],'excluded-marker'),
 ('local-reviewed',false,array['christian_life_prayer'],'excluded-marker');
`;
