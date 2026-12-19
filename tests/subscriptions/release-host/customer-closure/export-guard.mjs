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
// The actor helper also protects first-time profile creation. Never
// require an existing profile inside it. Narrow only these four exports.
const dataRoutes=[
 ['public.export_my_push_records_v1','9df90b9fc063f0fc448f0b0665e1aafac285fc24329ed696ee5c4c5155186a86'],
 ['public.export_my_billing_records_v1','c98e03cc7a1c0566a316d2260002933500e244dd10e735a8226d79c0fd6da584'],
 ['private.community_export_records_v1','ae60874582dbb279ffb9df186332c5d3de824ff7d40517ef6f96ca1fba009273'],
 ['private.former_household_invitation_records_v1','2418bc69e33367002cb3986e96ed33d7fd49240df20d178c55aa79fedc2e8b5b']
];
const guard=dataRoutes.map(([name,digest])=>gate(name,digest)).join('\n');
const dataChanges=dataRoutes.map(([name])=>`
 execute replace(pg_get_functiondef('${name}()'::regprocedure),
  'private.staging_export_actor();',
  'private.staging_export_actor();
   IF NOT EXISTS(SELECT FROM public.profiles WHERE id=v_actor) THEN
     RAISE EXCEPTION ''data_export_unavailable'' USING ERRCODE=''42501'';
   END IF;');
`).join('\n');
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
export const statements=changes.map(c=>c[1]);
export const rehearsal=checks+dataChanges+statements.map(s=>' execute $ddl$'+s+'$ddl$;').join('\n');
export const calls=(denied)=>routes.map((route,i)=>denied?
 `begin perform ${route}; raise exception 'pending export accepted ${i}'; exception when insufficient_privilege then null; end;`:
 `if ${route} is null then raise exception 'missing active export ${i}'; end if;`).join('\n');
