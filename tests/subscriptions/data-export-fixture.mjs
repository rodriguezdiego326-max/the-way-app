// Synthetic local query adapter. It deliberately has no HTTP or write methods.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {specs} from './staging-export/personal/synthetic-fixture.mjs';

export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const A=id(1),B=id(2),FA=id(100),FB=id(200);
export const PRIVATE='OFFLINE_EXPORT_PRIVATE_SENTINEL';
// Independently modeled schema: Family children do not have profile_id, and
// REACH rows use user_id. These were the original export's invalid filters.
export const ownership={profiles:'id',memories:'user_id',prayers:'user_id',walk_reflections:'user_id',
 ask_conversations:'user_id',ask_messages:'user_id',family_profiles:'profile_id',
 family_members:'family_profile_id',family_walks:'family_profile_id',family_prayers:'family_profile_id',
 reach_people:'user_id',reach_conversations:'user_id',sermon_notes:'profile_id',legacy_events:'profile_id',
 legacy_life_seasons:'profile_id',legacy_letters:'profile_id',legacy_milestones:'profile_id',
 legacy_testimony:'profile_id',legacy_scripture_refs:'profile_id',legacy_year_reviews:'profile_id'};
export const TABLES=Object.keys(ownership);
export function fixture(){
 const listeners=new Set();
 const state={actor:A,queries:[],authReads:0,subscriptions:0,unsubscriptions:0,rows:{},pageCap:250,
  onQuery:null,onUser:null,deliveries:[],language:'en'};
 for(const [table,column] of Object.entries(ownership)){
  state.rows[table]=[A,B].map((actor,i)=>({id:table==='profiles'?actor:table==='family_profiles'?(i?FB:FA):id(10+i),
   [column]:column==='family_profile_id'?(i?FB:FA):actor,display_name:i?'Other account':'Own profile',
   title:i?'OTHER_ACCOUNT_DATA':'OWN_RECORD',body:i?'OTHER_ACCOUNT_DATA':'OWN_RECORD',
   email:PRIVATE,password:PRIVATE,internal_payload:PRIVATE}));
 }
 state.rows.family_account_memberships=[A,B].map((actor,i)=>({id:id(300+i),profile_id:actor,
  family_profile_id:i?FB:FA,role:'OWNER',invited_by_profile_id:PRIVATE,invite_code:PRIVATE}));
 state.rows.ask_messages.forEach((row,i)=>{row.conversation_id=state.rows.ask_conversations[i].id;});
 const session=actor=>actor?{user:{id:actor},access_token:'offline-'+actor}:null;
 const api={auth:{
  getSession:async()=>({data:{session:session(state.actor)},error:null}),
  getUser:async()=>{
   state.authReads++;
   return state.onUser?state.onUser():{data:{user:state.actor?{id:state.actor}:null},error:null};
  },
  onAuthStateChange:fn=>{
   listeners.add(fn);state.subscriptions++;
   return {data:{subscription:{unsubscribe(){listeners.delete(fn);state.unsubscriptions++;}}}};
  },
 },from:table=>{
  const spec=specs[table];
  const column=table==='family_account_memberships'?'profile_id':ownership[table]??spec?.owner;
  assert.ok(column,'unexpected table');
  const q={table};
  const builder={
   select(columns,options){assert.equal(columns,table==='family_account_memberships'?'id,profile_id,family_profile_id,role':spec?[...new Set([spec.key,spec.owner,...Object.keys(spec.fields)])].join(','):'*');assert.deepEqual(options,{count:'exact'});q.selection=columns;return this;},
   eq(field,value){assert.ok(field===column||(table==='family_profiles'&&field==='id'),'wrong ownership column for '+table);q.column=field;q.value=value;return this;},
   order(column,options){assert.equal(column,spec?.key??'id');q.key=column;assert.deepEqual(options,{ascending:true});return this;},
   range(from,to){q.from=from;q.to=to;assert.equal(to-from,249);return this;},
   async abortSignal(signal){
    q.signal=signal;state.queries.push(q);
    assert.ok(signal instanceof AbortSignal);
    const filtered=(state.rows[table]??[]).filter(row=>row[q.column]===q.value).sort((x,y)=>x[q.key].localeCompare(y[q.key]));
    const result={data:filtered.slice(q.from,Math.min(q.to+1,q.from+state.pageCap)),error:null,count:filtered.length};
    return state.onQuery?(await state.onQuery(q,result))??result:result;
   },
  };
  return builder;
 }};
 state.emitAuth=actor=>{state.actor=actor;for(const fn of listeners)fn(actor?'SIGNED_IN':'SIGNED_OUT',session(actor));};
 state.listenerCount=()=>listeners.size;
 globalThis.__exportApi=api;
 globalThis.__exportFixture=state;
 return {state,api};
}

export async function loadExporter(){
 const result=await build({stdin:{contents:"export {exportUserData} from './src/lib/productionEngine.ts'; export {exportUserDataWithSharedHouseholds,exportPersonalAccountData} from './src/lib/dataExport.ts';",resolveDir:process.cwd()},
  tsconfig:'tsconfig.app.json',
  // The erasure module imports transcription settings at module load.
  define:{'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"offline-only"'},
  bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-export',setup(b){
   b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'supabase',namespace:'offline'}));
   b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const supabase=globalThis.__exportApi;'}));
  }}]});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
