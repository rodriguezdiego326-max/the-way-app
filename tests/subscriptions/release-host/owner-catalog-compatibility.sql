-- Count compatible metadata without returning titles, IDs or passage bodies.
begin read only;set local search_path=pg_catalog;set local statement_timeout='4s';
with idx as (select s.id,s.title,s.source_type,s.authority_level,a.name,coalesce(s.chapter,s.section) as section, array(select distinct tag from public.source_chunks c cross join lateral unnest(c.doctrine_tags) tag where c.source_id=s.id and c.verified and tag ~ '^[a-z0-9_]{1,80}$') as tags from public.library_sources s left join public.library_authors a on a.id=s.author_id where s.verified and s.content_status='verified')
select count(*)::int as entries,
count(*)filter(where title is null or trim(title)='' or length(title)>512 or title~'[[:cntrl:]]'
or (name is not null and (trim(name)='' or length(name)>512 or name~'[[:cntrl:]]'))
or (section is not null and (trim(section)='' or length(section)>512 or section~'[[:cntrl:]]'))
or source_type is null or source_type not in ('scripture','creed','confession','catechism','historic_theologian','modern_teacher','editorial','family_discipleship','apologetics','church_history','biblical_theology')
or authority_level is null or authority_level not between 1 and 6 or cardinality(tags)>50)::int as incompatible,
count(*) filter(where cardinality(tags)>0)::int as tagged from idx;rollback;
