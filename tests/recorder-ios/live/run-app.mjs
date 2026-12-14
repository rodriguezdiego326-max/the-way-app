import {sermonRecorderNative as native} from '@/lib/sermonRecorderNative';
const jobId='12df896f-8a98-44dc-9d52-7c8ff0d17851';
const uploadUrl='https://axlfbhiedcrefyffmfvs.supabase.co/storage/v1/object/sermon-transcription-temp/86282b29-ff25-40d3-a971-19405976320d/'+jobId+'/part-0.m4a';
let phase='prepare';
async function run(){
  const {original}=await native.probe({prepare:true});
  if(!original) throw Error();
  const {token,parts}=await native.prepareTranscriptionParts({fileName:'probe.m4a'});
  try {
    if(parts.length!==1 || parts[0].sizeBytes>65536 || parts[0].sizeBytes<1024) throw Error();
    const upload=()=>native.uploadTranscriptionPart({jobId,token,partIndex:0,uploadUrl});
    phase='upload';
    const first=await upload();
    if(!first.success || first.uploadedBytes!==parts[0].sizeBytes) throw Error();
    await native.probe({token});
    phase='cancel';
    const interrupted=await upload().then(()=>false,e=>e.code==='upload_cancelled');
    if(!interrupted || !(await native.probe({token})).confirmed) throw Error();
    if(!(await native.cancelTranscriptionUploads({jobId})).settled) throw Error();
  } finally { await native.cleanupTranscriptionParts({token}); }
  phase='cleanup';
  const after=await native.probe({token});
  if(!after.removed || !after.original) throw Error();
  await native.probe({stage:'completed'});
}
run().catch(()=>native.probe({stage:'failed_'+phase}));
