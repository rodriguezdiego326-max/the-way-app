import test from 'node:test';
import assert from 'node:assert/strict';
import {exercise,user,origin,jobId} from './exercise.mjs';
const ok={error:null};
for(const mode of ['pass','wrong user','closed window','upload','cancel','mismatch','late write','timeout','local','remote','signout']){
  test('device storage • '+mode,async()=>{
    const events=[];
    let count=0;
    const storage={
      list:async()=>({data:[]}),
      download:async()=>({data:new Blob([new Uint8Array(4000)])}),
      upload:async()=>({error:mode==='late write'?null:{statusCode:mode==='timeout'?504:403}})
    };
    const client={
      storage:{from:()=>storage},
      auth:{
        signInWithPassword:async()=>({data:{session:{access_token:'dummy'},user:{id:mode==='wrong user'?'other':user}}}),
        getUser:async()=>({data:{user:{id:user}}}),
        signOut:async()=>{events.push('logout');return {error:mode==='signout'};}
      },
      from:()=>({eq(){return this;},select(){return this;},delete(){events.push('close');return this;},data:mode==='closed window'?[]:[{}]})
    };
    const native={
      probe:async()=>({original:true,removed:mode!=='local',confirmed:true,matches:mode!=='mismatch'}),
      prepareTranscriptionParts:async()=>({token:'part',parts:[{sizeBytes:4000}]}),
      uploadTranscriptionPart:async input=>{
        assert.equal(input.uploadUrl,origin+'/storage/v1/object/sermon-transcription-temp/'+user+'/'+jobId+'/part-0.m4a');
        events.push('upload');
        if(mode==='upload')throw Error();
        if(++count===2 && mode!=='cancel')throw {code:'upload_cancelled'};
        return {success:true,uploadedBytes:4000};
      },
      cancelTranscriptionUploads:async()=>({settled:true}),
      cleanupTranscriptionParts:async()=>events.push('local')
    };
    const result=exercise(client,native,'key','test',()=>{},async()=>{events.push('remote');if(mode==='remote')throw Error();},async ms=>assert.equal(ms,10000));
    if(mode==='pass')assert.equal(await result,4000);
    else await assert.rejects(result);
    assert.equal(events.at(-1),'logout');
    if(['wrong user','closed window'].includes(mode))assert.deepEqual(events,['logout']);
    else assert.deepEqual(events.slice(-3),['local','remote','logout']);
  });
}
