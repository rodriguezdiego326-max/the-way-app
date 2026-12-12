// TEST ONLY: simulated HTTP backed by local PostgreSQL and synthetic Auth.
import {INPUT,sessionId,fakeToken} from '../hosted/offline-fixture.mjs';
import {LABELS,EMAILS} from '../hosted/model.mjs';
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
        const selection=u.searchParams.get('select'),key=u.searchParams.get('order').split('.')[0];
        const rows=(await tx.query(`SELECT to_jsonb(t) AS row FROM (SELECT ${selection} FROM public.${table} WHERE ${column}=$1 ORDER BY ${key} OFFSET $2 LIMIT $3)t`,[value,offset,pageCap])).rows.map(r=>r.row);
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
