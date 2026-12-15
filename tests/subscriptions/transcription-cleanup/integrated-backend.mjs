// External boundaries only. The integrated suite uses the shipping client, Edge
// handler, screens, hooks and IndexedDB store; no provider or hosted API is called.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const edgeSource=ts.transpileModule(readFileSync('supabase/functions/transcribe-sermon-part/index.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
export const owner='6193edc1-4755-45af-97a4-01011ba076d1';
export const peer='b17e9d73-8204-4d38-ade7-2ca81daedb33';
export const deferred=()=>Promise.withResolvers();
export function backend(answers){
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
    auth:{getSession:async()=>({data:{session:state.account?{user:{id:state.account},access_token:'synthetic-'+state.account}:null}}),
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
  let serve;
  vm.runInNewContext(edgeSource,{exports:{},require:()=>({createClient:()=>api}),
    Deno:{serve:fn=>{serve=fn;},env:{get:()=> 'synthetic'}},
    console:{warn(){},error(){}},Request,Response,FormData,AbortSignal,Error,
    fetch:async(url,{body})=>{
      assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
      const part=body.get('file'),index=Number(part.name.match(/^part-(\d+)\.m4a$/)[1]);
      state.calls.provider.push(index);state.activeProvider++;
      try{await state.providerGate?.promise;return Response.json({text:answers[index]});}
      finally{state.activeProvider--;}
    },
  });
  api.functions={invoke:async(name,{body})=>{
    assert.equal(name,'transcribe-sermon-part');state.calls.invokes.push(body.partIndex);
    if(body.partIndex===state.interruptBeforePart&&!state.interrupted){
      state.interrupted=true;return{error:{context:Response.json({error:'audio_missing'},{status:404})}};
    }
    if(body.partIndex===state.loseBeforePart&&!state.lost){state.lost=true;return{error:new Error('synthetic unknown transport result')};}
    const token='synthetic-'+state.account;
    const response=await serve(new Request('https://offline.invalid',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}));
    if(body.partIndex===state.loseAfterPart&&!state.lost){assert.ok(response.ok);state.lost=true;return{error:new Error('synthetic response lost after persistence')};}
    return response.ok?{data:await response.json()}:{error:{context:response}};
  }};
  const native={
    prepareTranscriptionParts:async({fileName,token=randomUUID()})=>{
      assert.ok(state.originals.has(fileName));state.calls.prepare++;
      await state.prepareGate?.promise;
      state.parts.add(token);
      return{token,parts:answers.map((_,partIndex)=>({partIndex,startMs:partIndex*6000,endMs:(partIndex+1)*6000,sizeBytes:16}))};
    },
    uploadTranscriptionPart:async({uploadUrl,partIndex})=>{
      assert.ok(uploadUrl.startsWith('https://offline.invalid/storage/v1/object/sermon-transcription-temp/'));
      state.calls.uploads.push(partIndex);state.objects.set(uploadUrl.split('/sermon-transcription-temp/')[1],new Blob(['generated fixture '+partIndex],{type:'audio/mp4'}));
      return{success:true,httpStatus:200,uploadedBytes:16};
    },
    cancelTranscriptionUploads:async()=>{state.calls.cancel++;return{settled:true};},
    cleanupTranscriptionParts:async({token})=>{state.calls.cleanup++;if(state.localError)throw Error('synthetic native deletion failure');state.parts.delete(token);},
    deleteRecording:async({fileName})=>{state.originals.delete(fileName);},
    playRecording:async()=>{state.calls.playback++;return{loaded:true,playing:false,positionMs:0,durationMs:12000};},
    stopPlayback:async()=>{},playbackStatus:async()=>({loaded:true,playing:false,positionMs:0,durationMs:12000}),
  };
  return Object.assign(state,{api,native});
}
