import assert from 'node:assert/strict';
export const BUCKET='sermon-transcription-temp';
export const ACTORS={A:'86282b29-ff25-40d3-a971-19405976320d',B:'540f37c1-1da3-4dab-b282-4873a72d3c07'};
export const JOB='d7f67d1a-8176-40ef-95fd-c1ad15907359';
export const folder=a=>`${ACTORS[a]}/${JOB}`;
export async function exercise(clients,removeTemporaryCloudAudio){
 const stores=Object.fromEntries(['A','B'].map(a=>[a,clients[a].storage.from(BUCKET)]));
 const paths={A:[0,1].map(n=>`${folder('A')}/part-${n}.m4a`),B:[`${folder('B')}/part-0.m4a`]};
 const checked=[];let ready=false;
 const list=async(a,p)=>{const r=await stores[a].list(p,{limit:100,offset:0,sortBy:{column:'name',order:'asc'}});assert.equal(r.error,null);assert.ok(Array.isArray(r.data));return r.data.map(x=>x.name).sort();};
 try{
  for(const a of ['A','B'])assert.deepEqual(await list(a,folder(a)),[]);
  ready=true;
  const bytes=new Uint8Array(32);bytes.set([0,0,0,24,102,116,121,112,77,52,65,32]);
  for(const a of ['A','B'])for(const p of paths[a]){const r=await stores[a].upload(p,bytes,{contentType:'audio/mp4',upsert:false});assert.equal(r.error,null);}
  assert.deepEqual(await list('A',folder('A')),['part-0.m4a','part-1.m4a']);assert.deepEqual(await list('B',folder('B')),['part-0.m4a']);checked.push('own_upload_list');
  assert.deepEqual(await list('A',folder('B')),[]);assert.deepEqual(await list('B',folder('A')),[]);checked.push('peer_list_hidden');
  assert.ok((await stores.A.download(paths.B[0])).error);checked.push('peer_download_denied');
  assert.ok((await stores.A.upload(paths.B[0],bytes,{contentType:'audio/mp4',upsert:true})).error);checked.push('peer_upsert_denied');
  await stores.A.remove(paths.B);
  assert.deepEqual(await list('B',folder('B')),['part-0.m4a']);checked.push('peer_delete_preserved');
  await removeTemporaryCloudAudio(stores.A,ACTORS.A,JOB);
  assert.deepEqual(await list('A',folder('A')),[]);assert.ok((await stores.A.download(paths.A[0])).error);assert.deepEqual(await list('B',folder('B')),['part-0.m4a']);checked.push('actual_helper_cleanup_peer_preserved');
  await removeTemporaryCloudAudio(stores.B,ACTORS.B,JOB);
  await removeTemporaryCloudAudio(stores.B,ACTORS.B,JOB);
  assert.deepEqual(await list('B',folder('B')),[]);assert.ok((await stores.B.download(paths.B[0])).error);checked.push('repeat_cleanup_empty_download_denied');
  return checked;
 }finally{
  if(ready)for(const a of ['A','B']){const r=await stores[a].remove(paths[a]);assert.equal(r.error,null);assert.deepEqual(await list(a,folder(a)),[]);}
 }
}
