-- Preserve the singleton if the armed owner account is deleted.
create function private.communication_branded_owner_clear_control()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.owner_id is null then
  new.session_id:=null;new.expires_at:=null;new.footer_hash:=null;
 end if;
 return new;
end;
$$;
revoke all on function private.communication_branded_owner_clear_control() from public,anon,authenticated,service_role;
create trigger communication_branded_owner_clear_control before update of owner_id on private.communication_branded_owner_control for each row execute function private.communication_branded_owner_clear_control();
alter table private.communication_branded_owner_control drop constraint communication_branded_owner_control_owner_id_fkey;
alter table private.communication_branded_owner_control add constraint communication_branded_owner_control_owner_id_fkey foreign key(owner_id) references auth.users(id) on delete set null;
