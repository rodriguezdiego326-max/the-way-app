// Two separate physical fixture processes. No microphone, network, or real account.
// Native writes immutable generated audio; shipping IndexedDB capture/recovery
// logic owns journal/metadata. Owner explicitly terminates and reopens the fixture.
import * as store from '../../src/lib/sermonRecordingStore.ts';
import {inspectSermonCaptureCandidates,recoverSelectedSermonCapture} from '../../src/lib/sermonCaptureRecovery.ts';
import {realNative} from '../sermon-screen-device/native-boundary.mjs';
import assert from '../sermon-screen-device/assert.mjs';
import {owner,peer,backend} from '../sermon-screen-device/backend.mjs';
import * as journal from '../../src/lib/transcriptionRecoveryJournal.ts';
import * as terminal from '../../src/lib/transcriptionCleanupQueue.ts';
import {recoverRecording} from '../../src/lib/transcriptionRecovery.ts';
import {withSermonAccountErasure} from '../../src/lib/sermonAccountErasure.ts';
import {recoverSermonDeletions} from '../../src/lib/sermonDeletion.ts';
const ids=[1,2,3,4,5,6,7].map(n=>'50000000-0000-4000-8000-00000000000'+n);
const file=id=>id+'.m4a';
const accountOwner='60000000-0000-4000-8000-000000000011';
const accountTerminal='60000000-0000-4000-8000-000000000012';
const accountIds=[8,9].map(n=>'50000000-0000-4000-8000-00000000000'+n);
const audioToken='60000000-0000-4000-8000-000000000001';
export async function processRestart(beforeReady) {
  const state=await realNative.probe({restartPhase:'state'});
  globalThis.__flow={native:realNative};
  if(!state.prior.processNonce) {
    await store.beginSermonCapture(owner,ids[0]);
    await store.beginSermonCapture(owner,ids[1]);
    await store.beginSermonCapture(peer,ids[2]);
    // ids[3] is a valid but unbound original. Never inferred or adopted.
    await realNative.probe({restartPhase:'seedFiles'});
    const completed=await store.beginSermonCapture(owner,ids[4]);
    await store.finishSermonCapture(completed,390000);
    await store.saveSermonTranscript({recordingId:ids[4],text:'Saved generated transcript before termination',createdAt:'2026-12-14'});
    journal.rememberRecovery(localStorage,owner,ids[4],ids[5]);
    journal.setPendingDispatch(localStorage,owner,ids[5],0);
    await realNative.prepareTranscriptionParts({fileName:file(ids[4]),token:ids[5]});
    assert.ok((await realNative.probe()).temporaryFiles>0);
    const toDelete=await store.beginSermonCapture(owner,ids[6]);
    await store.finishSermonCapture(toDelete,390000);
    await store.saveSermonTranscript({recordingId:ids[6],text:'Generated deletion fixture',createdAt:'2026-12-14'});
    const deletion=await store.beginSermonDeletion(owner,ids[6],'recording');
    await store.markSermonDeletionRemoteClosed(deletion); // synthetic confirmed remote closure, no real service contact
    assert.equal(await store.readOwnedAudioExportBinding(owner,ids[4]),file(ids[4]));
    assert.ok((await realNative.prepareOriginalAudioExport({fileName:file(ids[4]),token:audioToken})).sizeBytes>0);
    await realNative.cleanupAbandonedOriginalAudioExports();
    await realNative.probe({restartPhase:'audioExportPrepared'});
    const accountSaved=await store.beginSermonCapture(accountOwner,accountIds[0]);
    await store.finishSermonCapture(accountSaved,390000);
    await store.saveSermonTranscript({recordingId:accountSaved.id,text:'Generated account erasure fixture',createdAt:'2026-12-14'});
    await store.beginSermonCapture(accountOwner,accountIds[1]);
    store.acquireSermonAccountErasure(accountOwner);
    terminal.rememberTerminalCleanup(localStorage,accountOwner,accountTerminal);
    const accountPlan=await store.stageSermonAccountErasure(accountOwner,true);
    assert.equal(accountPlan.length,2);
    await realNative.probe({restartPhase:'verifyAccountIntact'});
    await beforeReady();
    await realNative.probe({physicalPhase:'persistReady'});
    return null;
  }
  assert.notEqual(state.processNonce,state.prior.processNonce);
  assert.notEqual(state.pid,state.prior.pid);
  await realNative.probe({restartPhase:'audioExportAbsent'});
  assert.ok((await realNative.prepareOriginalAudioExport({fileName:file(ids[4]),token:audioToken})).sizeBytes>0);
  const audioProtection=(await realNative.probe({restartPhase:'audioExportPrepared'})).audioProtection;
  assert.equal(audioProtection.completeRawValue,true);
  assert.equal(audioProtection.excludedFromBackup,true);
  assert.equal(audioProtection.completeURLValue,true);
  assert.equal(audioProtection.directoryTypeAndExcluded,true);
  assert.equal(audioProtection.directoryProtectionClaimed,false);
  await realNative.cleanupOriginalAudioExport({token:audioToken});
  await realNative.cleanupOriginalAudioExport({token:audioToken});
  await realNative.probe({restartPhase:'audioExportAbsent'});
  assert.equal((await realNative.probe()).temporaryFiles,0);
  assert.equal((await store.listSermonCaptureIntents(owner)).length,2);
  assert.equal((await store.listSermonCaptureIntents(peer)).length,1);
  assert.equal((await store.listSermonRecordings(owner)).length,2);
  assert.equal(journal.listRecovery(localStorage,owner)[0].pendingPart,0);
  assert.equal((await store.getSermonTranscript(ids[4])).text,'Saved generated transcript before termination');
  assert.deepEqual(await inspectSermonCaptureCandidates(owner,async()=>false),[]);
  const candidates=await inspectSermonCaptureCandidates(owner,async()=>true);
  assert.equal(candidates.length,2);
  assert.equal(candidates.find(row=>row.intent.id===ids[0]).state,'readable');
  assert.ok(['missing','unreadable'].includes(candidates.find(row=>row.intent.id===ids[1]).state));
  assert.equal(await store.getSermonRecording(ids[0]),null);
  assert.equal((await store.listSermonCaptureIntents(owner)).length,2);
  await recoverSelectedSermonCapture(owner,ids[0],async()=>true);
  const saved=(await store.getSermonRecording(ids[0])).meta;
  assert.equal(saved.profileId,owner);assert.equal(saved.fileName,file(ids[0]));
  assert.ok(Math.abs(saved.durationMs-390000)<2000);
  assert.equal(await store.getSermonRecording(ids[2]),null);
  assert.equal(await store.getSermonRecording(ids[3]),null);
  assert.equal((await store.listSermonCaptureIntents(peer)).length,1);
  assert.equal((await inspectSermonCaptureCandidates(owner,async()=>true)).length,1);
  assert.equal((await store.listSermonRecordings(owner)).length,3);
  assert.equal((await inspectSermonCaptureCandidates(peer,async()=>true)).length,1);
  await recoverSelectedSermonCapture(peer,ids[2],async()=>true);
  assert.equal((await store.getSermonRecording(ids[2])).meta.profileId,peer);
  // Simulated service state is seeded afresh, not claimed to survive remotely.
  const service=backend(['unused'],realNative);globalThis.__flow=service;
  const abandoned=owner+'/'+ids[5]+'/part-0.m4a';
  service.rows.sermon_transcripts.push({user_id:owner,recording_id:ids[4],current_job_id:ids[5],status:'processing',part_count:2});
  service.objects.set(abandoned,new Blob(['synthetic upload marker']));
  service.account=peer;
  assert.equal(await recoverRecording(owner,ids[4]),false);
  assert.equal(journal.listRecovery(localStorage,owner).length,1);assert.equal(service.calls.deletes.length,0);
  service.account=owner;
  assert.equal(await recoverRecording(owner,ids[4]),true);
  assert.equal(journal.listRecovery(localStorage,owner).length,0);
  assert.deepEqual(service.calls.invokes,[]);assert.deepEqual(service.calls.provider,[]);
  assert.equal(service.rows.sermon_transcripts.length,0);assert.ok(!service.objects.has(abandoned));assert.ok(service.objects.has(service.control));
  assert.equal((await store.getSermonTranscript(ids[4])).text,'Saved generated transcript before termination');
  await realNative.probe({restartPhase:'verify'});
  assert.equal((await store.listSermonDeletions(owner))[0].id,ids[6]);
  assert.equal((await store.listSermonDeletions(owner))[0].remoteClosed,true);
  const deleteCount=service.calls.deletes.length;
  service.account=peer;
  assert.equal(await recoverSermonDeletions(owner,()=>true),1);
  await realNative.probe({restartPhase:'verify'});
  assert.equal(service.calls.deletes.length,deleteCount);
  service.account=owner;
  assert.equal(await recoverSermonDeletions(owner,()=>true),0);
  assert.equal(service.calls.deletes.length,deleteCount);
  assert.equal(await store.getSermonRecording(ids[6]),null);
  assert.equal(await store.getSermonTranscript(ids[6]),null);
  assert.equal((await realNative.inspectInterruptedRecording({fileName:file(ids[6])})).state,'missing');
  // An already absent exact regular file is an idempotent native retry.
  await realNative.deleteRecording({fileName:file(ids[6])});
  await realNative.probe({restartPhase:'verifyDeleted'});
  // Device export's actual IndexedDB reader must join only this owner's saved
  // text and unresolved intent, including after an operating-system relaunch.
  const exportSnapshot=await store.readOwnedSermonSnapshot(owner);
  assert.equal(exportSnapshot.recordings.length,2);
  assert.equal(exportSnapshot.captures.length,1);
  assert.equal(exportSnapshot.captures[0].id,ids[1]);
  assert.equal(exportSnapshot.recordings.find(r=>r.meta.id===ids[4]).transcript.text,'Saved generated transcript before termination');
  assert.ok(exportSnapshot.recordings.every(r=>r.meta.profileId===owner));
  assert.ok(!JSON.stringify(exportSnapshot).includes(ids[2]));
  assert.ok(!JSON.stringify(exportSnapshot).includes(ids[3]));

  // Account-wide intent is real IndexedDB and survives the OS process kill.
  assert.equal((await store.listSermonDeletions(accountOwner)).length,2);
  await realNative.probe({restartPhase:'verifyAccountIntact'});
  // Existing synthetic Auth/backend, actual native file binding and deletion.
  service.api.auth.onAuthStateChange=()=>({data:{subscription:{unsubscribe(){}}}});
  service.native.inspectInterruptedRecording=options=>realNative.inspectInterruptedRecording(options);
  service.native.cleanupAbandonedOriginalAudioExports=()=>realNative.cleanupAbandonedOriginalAudioExports();
  let closed=0;
  const syntheticClose=async()=>{closed++;return {ok:true};};
  service.account=peer;
  let refused=false;
  try { await withSermonAccountErasure(accountOwner,'synthetic',syntheticClose); } catch {refused=true;}
  assert.ok(refused);assert.equal(closed,0);
  await realNative.probe({restartPhase:'verifyAccountIntact'});
  service.account=accountOwner;
  assert.equal(terminal.exportCleanupQueue(localStorage,accountOwner).length,1);
  const accountTemp=accountOwner+'/'+accountTerminal+'/part-0.m4a';
  service.objects.set(accountTemp,new Blob(['generated completed-job marker']));
  assert.equal((await withSermonAccountErasure(accountOwner,'synthetic',syntheticClose)).ok,true);
  assert.equal(closed,1);
  assert.equal(terminal.exportCleanupQueue(localStorage,accountOwner).length,0);
  assert.ok(!service.objects.has(accountTemp));
  assert.equal((await store.listSermonDeletions(accountOwner)).length,0);
  assert.equal((await store.listSermonRecordings(accountOwner)).length,0);
  assert.equal((await store.listSermonCaptureIntents(accountOwner)).length,0);
  assert.equal(await store.getSermonTranscript(accountIds[0]),null);
  await realNative.probe({restartPhase:'verifyAccountErased'});
  await realNative.probe({restartPhase:'verifyDeleted'});
  assert.deepEqual(service.calls.provider,[]);assert.deepEqual(service.calls.invokes,[]);
  assert.ok(service.objects.has(service.control));
  // Explicit fixture teardown only, after original hashes and peer controls.
  await realNative.probe({restartPhase:'cleanup'});
  for(const intent of await store.listSermonCaptureIntents(owner))await store.forgetSermonCapture(intent);
  await store.deleteSermonRecordingMeta(ids[0]);await store.deleteSermonRecordingMeta(ids[2]);await store.deleteSermonRecordingMeta(ids[4]);
  return{originalsPreserved:true,peerPreserved:true,cleanupIdempotent:true,readableAdoptionExplicit:true,firstProcess:state.prior.processNonce,secondProcess:state.processNonce,firstPid:state.prior.pid,secondPid:state.pid,ownerScoped:true,readableRecovered:true,unreadablePreserved:true,unboundPreserved:true,cacheSwept:true,transcriptionJournalSurvived:true,savedTranscriptPreserved:true,noRedispatch:true,deviceExportSnapshot:true,deletionJournalSurvived:true,exactDeletionRecovered:true,audioExportCopyAndSweep:true,audioExportProtectionVerified:true,audioExportDualReadbackVerified:true,audioExportDirectoryTypeAndExcluded:true,audioExportDirectoryProtectionClaimed:false,previousTypedProtectionCastAccepted:audioProtection.previousTypedCastAccepted,accountErasureJournalSurvived:true,accountErasureExact:true};
}
