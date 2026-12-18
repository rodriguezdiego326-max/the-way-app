// TEST ONLY. Auth DDL and synthetic identities stay inside an in-memory database.
// This file is never imported by the hosted packager or qualification runner.
import {openDecember9Fixture,openFixture} from '../../isolated-ledger-fixture.mjs';
import {buildExportSchema} from '../../../../scripts/assemble-staging-export-schema.mjs';
import {buildHostedPacket} from '../../../../scripts/prepare-staging-export-hosted.mjs';
import {PROJECT,FIXTURE,EMAILS,LABELS,ORIGIN,read} from './model.mjs';
export const INPUT={projectRef:PROJECT,actorIds:Object.fromEntries(LABELS.map((a,i)=>[a,`10000000-0000-4000-8000-00000000000${i+1}`])),nonce:'a'.repeat(32)};
export const COMMIT='b'.repeat(40);
export const target=`SET LOCAL solapath.staging_project='${PROJECT}';SET LOCAL solapath.staging_purpose='${FIXTURE}';`;
export const packet=buildHostedPacket(INPUT,COMMIT);
export const sessionId=a=>`20000000-0000-4000-8000-00000000000${LABELS.indexOf(a)+1}`;
export async function openHostedFixture({currentLedger=false}={}){
  const db=await (currentLedger?openFixture():openDecember9Fixture());
  try{
    await db.transaction(tx=>tx.exec(`SET LOCAL solapath.staging_project='${PROJECT}';SET LOCAL solapath.staging_purpose='a17-export-v1';`+buildExportSchema().body));
    await db.transaction(tx=>tx.exec(`SET LOCAL solapath.staging_project='${PROJECT}';SET LOCAL solapath.staging_purpose='a17-export-indexes-v1';`+read('tests/subscriptions/staging-export/supporting-indexes.sql')));
    await db.exec(`ALTER TABLE auth.users ADD COLUMN email text,ADD COLUMN email_confirmed_at timestamptz,
      ADD COLUMN role text,ADD COLUMN last_sign_in_at timestamptz,ADD COLUMN is_anonymous boolean DEFAULT false;
      CREATE TABLE auth.refresh_tokens(id bigint);CREATE TABLE auth.mfa_factors(id uuid);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;`);
    for(const a of LABELS)await db.query("INSERT INTO auth.users(id,email,email_confirmed_at,role) VALUES($1,$2,now(),'authenticated')",[INPUT.actorIds[a],EMAILS[a]]);
    return db;
  }catch(e){await db.close();throw e;}
}
export function fakeToken(label,now=Date.now(),patch={}){
  return [{alg:'ES256',typ:'JWT'},{iss:ORIGIN+'/auth/v1',aud:'authenticated',role:'authenticated',aal:'aal1',
    sub:INPUT.actorIds[label],session_id:sessionId(label),exp:Math.floor(now/1000)+3600,...patch}]
    .map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.OFFLINE_SIGNATURE';
}
export function sqlProvider(db,{pageCap=250,mutate}={}){
  const calls=[];
  const fetchImpl=async(url,options)=>{
    const u=new URL(url),body=options.body?JSON.parse(options.body):undefined;
    let label,claims;
    if(options.headers.authorization){claims=JSON.parse(Buffer.from(options.headers.authorization.slice(7).split('.')[1],'base64url'));label=LABELS.find(a=>INPUT.actorIds[a]===claims.sub);}
    const call={path:u.pathname,query:u.searchParams,method:options.method,label};calls.push(call);
    let data,status=200,range;
    if(u.pathname==='/auth/v1/token'){
      label=LABELS.find(a=>EMAILS[a]===body.email);call.label=label;
      await db.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)',[sessionId(label),INPUT.actorIds[label]]);
      data={access_token:fakeToken(label),refresh_token:'OFFLINE_REFRESH_TOKEN_NEVER_LOG',token_type:'bearer',user:{id:INPUT.actorIds[label]}};
    }else if(u.pathname==='/auth/v1/user')data={id:INPUT.actorIds[label],email:EMAILS[label],email_confirmed_at:'2026-12-11T12:00:00Z'};
    else if(u.pathname==='/auth/v1/logout'){await db.query('DELETE FROM auth.sessions WHERE id=$1',[sessionId(label)]);status=204;data=null;}
    else{
      const table=u.pathname.slice('/rest/v1/'.length),column=[...u.searchParams.keys()].find(k=>!['select','order','offset','limit'].includes(k));
      const value=u.searchParams.get(column).slice(3),offset=Number(u.searchParams.get('offset'));
      const result=await db.transaction(async tx=>{
        await tx.exec('SET LOCAL ROLE authenticated');await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[INPUT.actorIds[label],JSON.stringify({session_id:sessionId(label)})]);
        const count=(await tx.query(`SELECT count(*)::int n FROM public.${table} WHERE ${column}=$1`,[value])).rows[0].n;
        const rows=(await tx.query(`SELECT to_jsonb(t) AS row FROM public.${table} t WHERE ${column}=$1 ORDER BY id OFFSET $2 LIMIT $3`,[value,offset,pageCap])).rows.map(r=>r.row);
        return {count,rows};
      });
      data=result.rows;status=result.count>data.length?206:200;
      range=(data.length?offset+'-'+(offset+data.length-1):'*')+'/'+result.count;
    }
    let response=new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json',...(range?{'content-range':range}:{})}});
    if(mutate)response=await mutate(call,response)??response;return response;
  };
  return {fetchImpl,calls};
}
