-- Staging V2 axlfbhiedcrefyffmfvs only. Do not execute on regular/production.
-- Strict preflight, exact reviewed digest, no DML or release flag changes.
do $repair$
declare
  f record;
  before_meta jsonb;
  after_meta jsonb;
  def text;
  old_body text;
  new_body text;
  fn oid;
  changed integer := 0;
begin
  perform set_config('lock_timeout','3s',true);
  lock table billing_candidate.purchase_binding_config, billing_candidate.feature_enforcement_config, billing_candidate.grace_config in share mode;
  if billing_candidate.release_enabled() is distinct from false
      or exists(select 1 from billing_candidate.purchase_binding_config where enabled)
      or exists(select 1 from billing_candidate.feature_enforcement_config where enabled)
      or exists(select 1 from billing_candidate.grace_config where enabled) then
    raise exception 'release_controls_not_disabled';
  end if;
  for f in select * from (values
   ('public.billing_commit_notification(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean)','c8239df80e7124c13d6e8736891635a498de401536613d2546e1b704b48987e3','9163999ff6f421096367bbb962fe905508edf0d0dd326885d0676c74bdbef47b'),
   ('public.billing_commit_refresh(text,uuid,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean)','497c6a5f015c3cbc1c71fcb0cec806400ce7284fa6fc81f57223c2fd0afa6190','173fb4db6261a09595ea48c46d0ad3e20e7553275443f841dcfc7410ab67d120')
  ) as targets(signature,old_sha,new_sha) loop
    fn := to_regprocedure(f.signature);
    if fn is null then raise exception 'missing_exact_signature: %',f.signature; end if;
    select to_jsonb(p)-'prosrc',p.prosrc,pg_get_functiondef(p.oid)
      into strict before_meta,old_body,def from pg_proc p where p.oid=fn;
    if encode(sha256(convert_to(old_body,'UTF8')),'hex') is distinct from f.old_sha
      or (select proowner::regrole::text from pg_proc where oid=fn) is distinct from 'postgres'
      or (select proacl::text from pg_proc where oid=fn) is distinct from '{postgres=X/postgres,service_role=X/postgres}'
      or (select proconfig from pg_proc where oid=fn) is distinct from array['search_path=""']::text[]
      or (select prosecdef from pg_proc where oid=fn) is distinct from false
      or has_function_privilege('anon',fn,'EXECUTE') or has_function_privilege('authenticated',fn,'EXECUTE')
      or not has_function_privilege('service_role',fn,'EXECUTE')
      or (length(old_body)-length(replace(old_body,'p_status<>4',''))) <> length('p_status<>4')
      then raise exception 'unexpected_exact_source_or_permissions: %',f.signature;
    end if;
    new_body := replace(old_body,'p_status<>4','p_status is distinct from 4');
    if encode(sha256(convert_to(new_body,'UTF8')),'hex') is distinct from f.new_sha
      then raise exception 'reviewed_body_hash_mismatch: %',f.signature;
    end if;
    execute replace(def,'p_status<>4','p_status is distinct from 4');
    select to_jsonb(p)-'prosrc',p.prosrc into strict after_meta,new_body from pg_proc p where p.oid=fn;
    if before_meta is distinct from after_meta or encode(sha256(convert_to(new_body,'UTF8')),'hex') is distinct from f.new_sha
      then raise exception 'postchange_catalog_mismatch: %',f.signature;
    end if;
    changed := changed+1;
  end loop;
  if changed<>2 or billing_candidate.release_enabled() is distinct from false then raise exception 'repair_scope_mismatch'; end if;
end $repair$;
