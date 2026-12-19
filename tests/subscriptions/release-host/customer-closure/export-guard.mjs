// Additional admission checks for the six reviewed export routes.
// Only layer these over the exact reviewed functions in a transaction.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export const routes=['community_records','billing_records','push_records','former_household_invitations',
 'communication_preferences','communication_email_history'].map(s=>'public.export_my_'+s+'_v1()');
const gate=(name,expected)=>`
 if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc
   where oid=to_regprocedure('${name}()') and prosecdef and pronargs=0)
   is distinct from '${expected}' then raise exception 'export source drift'; end if;
`;
const actor='private.staging_export_actor';
const guard=gate(actor,'f9651e35283d46b7896c3190065d1435d698608c2b161ace2db4f1efe7220ed9');
const actorChange=`create or replace function private.staging_export_actor()
returns uuid language sql stable security definer set search_path='' as $actor$
 select p.id from public.profiles p where p.id=private.billing_require_active_actor()
$actor$;`;
const changes=[
 ['communication-preferences','preference_export_candidate.export_preferences','19276d50bbdb6a00b1b479b8976db0c08c0f164ffcae3f158708143ed06436c4'],
 ['email-history','email_history_export_candidate.export_email_history','35dabd6b10378dadd6bea080e266c2696c298e56d3aecd5a58e1cc02b0f88114']
].map(([folder,name,digest])=>{
 const src=readFileSync(new URL('../../'+folder+'/projection.sql',import.meta.url),'utf8');
 const start=src.indexOf('CREATE FUNCTION '+name+'()');
 const end=src.indexOf('END $$;',start);
 assert.ok(start>=0&&end>start);
 const ddl=src.slice(start,end+7);
 assert.equal(createHash('sha256').update(ddl.split('$$')[1]).digest('hex'),digest);
 const mark=' SELECT coalesce(jsonb_agg(';
 assert.ok(ddl.includes(mark));
 return [gate(name,digest),ddl.replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION')
  .replace(mark,()=>` PERFORM 1 FROM public.profiles WHERE id=actor FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501'; END IF;
`+mark)];
});
export const checks=guard+changes.map(c=>c[0]).join('\n');
export const statements=[actorChange,...changes.map(c=>c[1])];
export const rehearsal=checks+statements.map(s=>' execute $ddl$'+s+'$ddl$;').join('\n');
export const calls=(denied)=>routes.map((route,i)=>denied?
 `begin perform ${route}; raise exception 'pending export accepted ${i}'; exception when insufficient_privilege then null; end;`:
 `if ${route} is null then raise exception 'missing active export ${i}'; end if;`).join('\n');
