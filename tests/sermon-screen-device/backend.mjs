// In-process service fixtures. No live Auth, database, Storage or provider call.
import assert from './assert.mjs';
const randomUUID=()=>crypto.randomUUID();
export const owner='6193edc1-4755-45af-97a4-01011ba076d1';
export const peer='b17e9d73-8204-4d38-ade7-2ca81daedb33';
export const deferred=()=>(()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};})();
export function backend(answers,realNative){
  const control=peer+'/'+randomUUID()+'/part-0.m4a';
  const state={account:owner,answers,objects:new Map([[control,new Blob(['peer control'])]]),
    rows:{sermon_transcripts:[],sermon_transcript_parts:[]},originals:new Set(),parts:new Set(),
    calls:{prepare:0,uploads:[],provider:[],invokes:[],cancel:0,cleanup:0,deletes:[],playback:0},
    localError:false,cloudError:false,deleteError:false,prepareGate:null,providerGate:null,
    interruptBeforePart:null,interrupted:false,loseBeforePart:null,loseAfterPart:null,lost:false,activeProvider:0,listeners:new Set(),control};
  const store={
    download:async path=>({data:state.objects.get(path)??null}),
    list:async path=>({data:[...state.objects.keys()].filter(k=>k.startsWith(path+'/')).map(k=>({name:k.slice(path.length+1)}))}),
    remove:async paths=>{
      if(state.cloudError)return{error:{message:'synthetic cleanup interruption'}};
      for(const path of paths){assert.notEqual(path,control);state.objects.delete(path);}
      return{};
    },
  };
  const api={
    auth:{getSession:async()=>({data:{session:state.account?{user:{id:state.account},access_token:'synthetic'}:null}}),
      getUser:async token=>({data:{user:[owner,peer].some(id=>token==='synthetic-'+id)?{id:token.slice(10)}:null}})},
    storage:{from:name=>{assert.equal(name,'sermon-transcription-temp');return store;}},
    from(table){
      assert.ok(Object.hasOwn(state.rows,table));
      const filters=[];let action;
      const matches=row=>filters.every(([key,value])=>Array.isArray(value)?value.includes(row[key]):row[key]===value);
      const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q;},in:(k,v)=>{filters.push([k,v]);return q;},
        update:value=>{action=value;return q;},
        single:async()=>{const row=state.rows[table].find(matches);return{data:row?Object.assign(row,action):null};},
        maybeSingle:async()=>({data:state.rows[table].find(matches)??null}),
        upsert:async(row,options)=>{
          const old=state.rows[table].find(r=>options.onConflict.split(',').every(k=>r[k]===row[k]));
          if(!old)state.rows[table].push({...row});else if(!options.ignoreDuplicates)Object.assign(old,row);
          return{};
        },
        delete:()=>{action='delete';return q;},
        then(resolve){
          assert.equal(action,'delete');
          state.calls.deletes.push({table,filters:[...filters],account:state.account});
          if(state.deleteError)return Promise.resolve(resolve({error:{message:'synthetic close interruption'}}));
          state.rows[table]=state.rows[table].filter(row=>!matches(row));
          return Promise.resolve(resolve({}));
        },
      };return q;
    },
  };
  api.functions={invoke:async(name,{body})=>{
    assert.equal(name,'transcribe-sermon-part');state.calls.invokes.push(body.partIndex);
    if(body.partIndex===state.interruptBeforePart&&!state.interrupted){state.interrupted=true;return{error:{context:new Response(JSON.stringify({error:'audio_missing'}),{status:404})}};}
    if(body.partIndex===state.loseBeforePart&&!state.lost){state.lost=true;return{error:new Error('synthetic unknown transport result')};}
    assert.ok(state.objects.has(body.storagePath));
    const account=state.account;
    assert.ok(state.rows.sermon_transcripts.some(row=>row.user_id===account&&row.current_job_id===body.jobId));
    state.calls.provider.push(body.partIndex);state.activeProvider++;
    try{
      await state.providerGate?.promise;
      if(!state.rows.sermon_transcripts.some(row=>row.user_id===account&&row.current_job_id===body.jobId))return{error:{context:new Response('{}',{status:409})}};
      if(!state.cloudError)state.objects.delete(body.storagePath);
      state.rows.sermon_transcript_parts.push({user_id:account,recording_id:body.recordingId,job_id:body.jobId,part_index:body.partIndex,text:answers[body.partIndex]});
      if(body.partIndex===state.loseAfterPart&&!state.lost){state.lost=true;return{error:new Error('synthetic response lost after persistence')};}
      return{data:{partIndex:body.partIndex,text:answers[body.partIndex]}};
    }finally{state.activeProvider--;}
  }};
  const native={
    prepareTranscriptionParts:async({fileName,token})=>{
      assert.ok(state.originals.has(fileName));state.calls.prepare++;
      await state.prepareGate?.promise;
      const result=await realNative.prepareTranscriptionParts({fileName,token});
      assert.equal(result.parts.length,2);
      assert.equal(result.parts[0].startMs,0);assert.equal(result.parts[0].endMs,363000);
      assert.equal(result.parts[1].startMs,357000);assert.ok(Math.abs(result.parts[1].endMs-390000)<=100);
      assert.ok(result.parts.every(p=>p.sizeBytes>1024&&p.sizeBytes<=5500000));
      state.parts.add(result.token);return result;
    },
    uploadTranscriptionPart:async(options)=>{
      assert.ok(options.uploadUrl.startsWith('https://recorder.invalid/storage/v1/object/sermon-transcription-temp/'));
      const result=await realNative.uploadTranscriptionPart(options);
      assert.ok(result.success&&result.uploadedBytes>1024);
      state.calls.uploads.push(options.partIndex);state.objects.set(options.uploadUrl.split('/sermon-transcription-temp/')[1],new Blob(['synthetic upload marker']));
      return result;
    },
    cancelTranscriptionUploads:async options=>{state.calls.cancel++;return realNative.cancelTranscriptionUploads(options);},
    cleanupTranscriptionParts:async({token})=>{state.calls.cleanup++;if(state.localError)throw Error('synthetic native deletion interruption');await realNative.cleanupTranscriptionParts({token});state.parts.delete(token);assert.ok((await realNative.probe({token})).removed);},
    deleteRecording:async({fileName})=>{await realNative.deleteRecording({fileName});state.originals.delete(fileName);},
    playRecording:async options=>{state.calls.playback++;return realNative.playRecording(options);},
    stopPlayback:async()=>realNative.stopPlayback(),playbackStatus:async()=>realNative.playbackStatus(),
    togglePlayback:async()=>realNative.togglePlayback(),seekPlayback:async options=>realNative.seekPlayback(options),
  };
  return Object.assign(state,{api,native});
}
