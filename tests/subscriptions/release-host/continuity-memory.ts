// Exercise the candidate retrieval handler inside the scoped test runtime.
// A failed table fetch must fail this test even if retrieval degrades to [].
import { retrieve } from './retrieve.ts';
import type { FixtureClient } from './continuity-exercise.ts';
const tables=['bible_notes','bible_reading_history','bible_bookmarks','bible_highlights',
 'walks','prayers','ask_conversations'];
export async function checkMemory(client:FixtureClient,id:string,on:boolean,question:string,scenario?:{current?:string,expected?:string,withdraw?:()=>Promise<void>}){
 const {data:{session}}=await client.auth.getSession();
 if(!session||session.user.id!==id)throw Error('identity');
 const origin=Deno.env.get('SUPABASE_URL');
 const token=session.access_token;
 let permissionReads=0;
 const seen=new Set<string>();
 let failed=false,attempts=0;
 const observe=async(location:string,init:RequestInit)=>{
  attempts++;
  try{
   const u=new URL(location);
   const path=u.pathname.replace(/^\/rest\/v1\//,'');
   const personal=tables.includes(path);
   if(u.origin!==origin||!['/auth/v1/user','profiles',...tables].includes(path)||
      (init.method??'GET')!=='GET'||init.redirect!=='error'||
      new Headers(init.headers).get('Authorization')!=='Bearer '+token||
      (personal&&(!on||u.searchParams.get('user_id')!=='eq.'+id))||
      (path==='profiles'&&u.searchParams.get('id')!=='eq.'+id))throw Error('scope');
   if(path==='profiles'&&++permissionReads===2&&scenario?.withdraw)await scenario.withdraw();
   const response=await fetch(location,init);
   if(!response.ok)throw Error('read');
   seen.add(path);
   return response;
  }catch{failed=true;throw Error('read refused')}
 };
 const r=await retrieve(new Request('https://fixture.invalid/',{method:'POST',
  headers:{authorization:'Bearer '+token},body:JSON.stringify({question,conversation_id:scenario?.current})}),observe);
 const answer=await r.json();
 const count=scenario?.expected||scenario?.withdraw?2:1;
 if(failed||permissionReads!==count||attempts!==(on?8+count:2)||seen.size!==(on?9:2)||r.status!==200||answer.error||
    !Array.isArray(answer.evidence)||answer.evidence.length!==(scenario?.expected?1:0))throw Error('memory outcome');
 if(scenario?.expected&&(answer.evidence[0].source_type!=='ask_conversation'||
    answer.evidence[0].source_id!==scenario.expected))throw Error('wrong evidence');
}
