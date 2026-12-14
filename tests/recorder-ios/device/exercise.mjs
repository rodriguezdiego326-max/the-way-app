export const user='86282b29-ff25-40d3-a971-19405976320d';
export const jobId='94862edf-76b6-4fac-9a43-183161a9de76';
export const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const folder=user+'/'+jobId;
const path=folder+'/part-0.m4a';
const bucket='sermon-transcription-temp';
function check(x){if(!x)throw Error('check');}
export async function exercise(client,native,key,password,stage,cleanup,pause){
  let authenticated=false,scope=false,token;
  const store=client.storage.from(bucket);
  const empty=async()=>{
    const r=await store.list(folder);
    check(!r.error && r.data.length===0);
  };
  try {
    stage('Sign-in');
    const login=await client.auth.signInWithPassword({email:'solapath-qualification-v2-a17-a@example.invalid',password});
    password='';
    authenticated=!!login.data?.session;
    check(authenticated && !login.error && login.data.user.id===user);
    check((await client.auth.getUser()).data.user.id===user);
    stage('Staging access');
    const gate=await client.from('sermon_transcripts').select('recording_id').eq('user_id',user).eq('recording_id','a17-device-live');
    check(!gate.error && gate.data.length===1);
    await empty();
    check((await native.probe({prepare:true})).original);
    const prepared=await native.prepareTranscriptionParts({fileName:'probe.m4a'});
    token=prepared.token;
    const parts=prepared.parts;
    check(parts.length===1 && parts[0].sizeBytes>1024 && parts[0].sizeBytes<=65536);
    const upload=()=>native.uploadTranscriptionPart({jobId,token,partIndex:0,
      uploadUrl:origin+'/storage/v1/object/'+bucket+'/'+path,accessToken:login.data.session.access_token,apiKey:key});
    stage('Audio upload');
    scope=true;
    const first=await upload();
    check(first.success && first.uploadedBytes===parts[0].sizeBytes);
    stage('Cancellation');
    const cancelled=await upload().then(()=>false,e=>e.code==='upload_cancelled');
    check(cancelled && (await native.probe({token})).confirmed);
    check((await native.cancelTranscriptionUploads({jobId})).settled);
    stage('Audio comparison');
    const download=await store.download(path);
    check(!download.error && download.data.size===first.uploadedBytes);
    const bytes=new Uint8Array(await download.data.arrayBuffer());
    let binary='';
    for(const b of bytes)binary+=String.fromCharCode(b);
    check((await native.probe({token,comparison:btoa(binary)})).matches);
    stage('Job closure');
    const closed=await client.from('sermon_transcripts').delete().eq('user_id',user).eq('recording_id','a17-device-live').select('recording_id');
    check(!closed.error && closed.data.length===1);
    const denied=async name=>{
      const r=await store.upload(name,bytes,{contentType:'audio/mp4',upsert:true});
      check(r.error && (String(r.error.statusCode)==='403'||/row.level security/i.test(r.error.message)));
    };
    stage('Late upload protection');
    await denied(path);
    await cleanup(store,user,jobId);
    await denied(folder+'/part-1.m4a');
    await pause(10000);
    await empty();
    return first.uploadedBytes;
  } finally {
    const failures=[];
    async function finish(name,action){try{await action();}catch{failures.push(name);}}
    if(token)await finish('Local cleanup',async()=>{
      await native.cleanupTranscriptionParts({token});
      const r=await native.probe({token});
      check(r.removed && r.original);
    });
    if(scope)await finish('Cloud cleanup',async()=>{await cleanup(store,user,jobId);await empty();});
    if(authenticated)await finish('Sign-out',async()=>check(!(await client.auth.signOut({scope:'local'})).error));
    if(failures.length){stage(failures.join(', '));throw Error('cleanup');}
  }
}
