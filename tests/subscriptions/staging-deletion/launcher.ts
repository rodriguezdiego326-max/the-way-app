// No end-user authority. A single signed GitHub job can start a fixed test
// only while a database operator has armed that exact revision in staging.
import {createRemoteJWKSet,jwtVerify} from 'npm:jose@6.1.0';
import postgres from 'npm:postgres@3.4.7';
import {exercise} from './exercise.ts';

const issuer='https://token.actions.githubusercontent.com';
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'));
const repo='rodriguezdiego326-max/the-way-app';
const ref='refs/heads/codex/ios-subscription-release-integration';
const base='https://axlfbhiedcrefyffmfvs.supabase.co';
const audience='solapath-staging-deletion-v1';
const respond=(out:unknown,status:number)=>Response.json(out,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async (req:Request)=>{
  if (Deno.env.get('SUPABASE_URL')!==base || req.method!=='POST' || req.body!==null && (req.headers.get('content-length')!=='0') ||
      new URL(req.url).search) return respond({code:'request'},403);
  const auth=req.headers.get('authorization')??'';
  if(!auth.startsWith('Bearer ')||auth.length>12000) return respond({code:'authorization'},401);
  let sha:string;
  try{
    const {payload:p}=await jwtVerify(auth.substring(7),keys,{issuer,audience,algorithms:['RS256'],
      maxTokenAge:120,requiredClaims:['iat','exp','sha','workflow_ref','workflow_sha']});
    if(p.repository!==repo||p.repository_id!=='1340974872'||p.repository_owner_id!=='319137936'||
       p.ref!==ref||p.event_name!=='push'||p.run_attempt!=='1'||p.runner_environment!=='github-hosted'||
       p.workflow_ref!==repo+'/.github/workflows/staging-deletion-once.yml@'+ref||
       p.sha!==p.workflow_sha||typeof p.sha!=='string'||!/^[a-f0-9]{40}$/.test(p.sha))
      return respond({code:'identity'},403);
    sha=p.sha;
  } catch {return respond({code:'signature'},401);}
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!,{
    prepare:false,max:1,connect_timeout:8,idle_timeout:4,onnotice:()=>{},
  });
  try {
    const bound=await sql.unsafe(`update private.deletion_rehearsal set claimed_at=clock_timestamp()
      where revision=$1 and claimed_at is null and expires_at>clock_timestamp()
      and expires_at<clock_timestamp()+interval '20 minutes' and block_data is null and block_auth is null
      and exists (select from supabase_migrations.schema_migrations where version='20261210161822'
        and encode(sha256(convert_to(array_to_string(statements,E'\\n'),'UTF8')),'hex')=
        'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e')
      returning 1`,[sha]);
    if(bound.length!==1) return respond({code:'unarmed'},403);
    const result=await exercise(sql,sha);
    return respond(result,result.ok?200:409);
  } catch {return respond({code:'staging_database'},503);}
  finally {await sql.end({timeout:2}).catch(()=>{});}
});
