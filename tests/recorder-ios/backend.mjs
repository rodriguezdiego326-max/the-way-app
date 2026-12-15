// Synthetic data only. The app bundle contains no Supabase client.
export const owner = '00000000-0000-4000-8000-000000000001';
export const peer = '00000000-0000-4000-8000-000000000002';
export const state = {user:owner, offline:false, files:new Set(), reads:0, saves:0, deletes:0, unsafe:false, erasingOwners:new Set()};
// Synthetic owner guard only; the shipping store is not replaced outside this fixture.
export function isSermonAccountErasureActive(id) { return state.erasingOwners.has(id); }
export async function saveSermonTranscript() { state.saves++; }
export async function deleteSermonTranscript() { throw Error('unexpected deletion'); }
function scoped(path) {
  if (state.user !== owner || !path.startsWith(owner + '/')) {
    state.unsafe = true;
    throw Error('account mismatch');
  }
}
export const supabase = {
  auth:{getSession:async()=>({data:{session:{user:{id:state.user},access_token:'synthetic'}}})},
  from(table) {
    return {
      upsert:async()=>({error:null}),
      update() {
        const q = {eq(k,v){if(k==='current_job_id') q.id=v;return q;},in:()=>q,select:()=>q,
          single:async()=>({data:{current_job_id:q.id},error:null})};
        return q;
      },
      delete() {
        if(table==='sermon_transcripts') state.deletes++;
        return {eq(){return this;},error:null};
      }
    };
  },
  functions:{invoke:async(_name,{body})=>({data:{partIndex:body.partIndex,text:'Synthetic transcript'},error:null})},
  storage:{from:()=>({
    async list(folder) {
      scoped(folder);
      state.reads++;
      if(state.offline) throw Error('offline');
      return {data:state.files.has(folder)?[{name:'part-0.m4a'}]:[],error:null};
    },
    async remove(paths) {
      for(const path of paths) {
        scoped(path);
        state.files.delete(path.slice(0,path.lastIndexOf('/')));
      }
      return {error:null};
    }
  })}
};
