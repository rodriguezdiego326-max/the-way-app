import {runCases} from '../sermon-screen-device/suite.mjs';
import {processRestart} from './restart.mjs';
import {realNative} from '../sermon-screen-device/native-boundary.mjs';
import assert from '../sermon-screen-device/assert.mjs';
const title=document.getElementById('title'), detail=document.getElementById('detail'), run=document.getElementById('run');
document.getElementById('version').textContent='Fixture build '+__BUILD__+' • '+__SOURCE__.slice(0,12);
const blocked=()=>{throw Error('Network access is disabled in this device check');};
window.fetch=blocked;window.XMLHttpRequest=blocked;window.WebSocket=blocked;window.EventSource=blocked;
const native=phase=>realNative.probe({physicalPhase:phase});
let busy=false, stage='initial';
function waitForTap(label,heading,description){
 title.textContent=heading;detail.textContent=description;run.textContent=label;run.hidden=false;
 return new Promise(resolve=>{run.onclick=()=>{run.hidden=true;run.onclick=null;resolve();};});
}
async function beforeReady(){
 stage='preparation';
 const preparation=await native('prepared');assert.equal(preparation.activeTokenPreserved,true);
 await waitForTap('Begin lock check','Protected copy prepared','Immediately lock your iPhone, wait about 12 seconds, then unlock and reopen. Use a passcode-protected device. Do not force-close yet.');
 stage='lock';
 title.textContent='Waiting for protected data denial';detail.textContent='Lock now. Wait about 12 seconds, unlock and return here.';
 const checked=await native('lock');assert.equal(checked.lock.freshDescriptorDenied,true);assert.equal(checked.unlock.freshDescriptorReadable,true);
 await waitForTap('Verify generated copy locally','Lock denial and unlock verified','This local UIKit activity reads only the selected generated copy. Nothing leaves this app.');
 stage='localActivity';
 const share=await native('localActivity');assert.equal(share.completed,true);assert.equal(share.selectedCopyOnly,true);
 stage='persistReady';
}
const yes=(proof,key)=>{assert.equal(proof[key],true);return true;};
function recovery(proof){
 // These flags follow the exact previously qualified recovery assertions, not
 // a replacement synthetic proof. The native reopen additionally verified the
 // seed and exact abandoned path absence independently.
 return {
  abandonedCopyAbsent:yes(proof,'audioExportCopyAndSweep'),
  originalsPreserved:yes(proof,'originalsPreserved'),
  peerPreserved:yes(proof,'peerPreserved'),
  unboundPreserved:yes(proof,'unboundPreserved'),
  unreadablePreserved:yes(proof,'unreadablePreserved'),
  cleanupIdempotent:yes(proof,'cleanupIdempotent'),
  nativePartsSwept:yes(proof,'cacheSwept'),
  ownerScoped:yes(proof,'ownerScoped'),
  readableAdoptionExplicit:yes(proof,'readableAdoptionExplicit'),
  transcriptionJournalSurvived:yes(proof,'transcriptionJournalSurvived'),
  savedTranscriptPreserved:yes(proof,'savedTranscriptPreserved'),
  noRedispatch:yes(proof,'noRedispatch'),
  deletionJournalSurvived:yes(proof,'deletionJournalSurvived'),
  exactDeletionRecovered:yes(proof,'exactDeletionRecovered'),
  accountErasureJournalSurvived:yes(proof,'accountErasureJournalSurvived'),
  accountErasureExact:yes(proof,'accountErasureExact'),
  deviceExportSnapshot:yes(proof,'deviceExportSnapshot')
 };
}
function display(record,receiptHash){
 run.hidden=true;document.getElementById('root').replaceChildren();
 const pass=record.status==='PHYSICAL_FIXTURE_TEST_PASS';
 title.textContent=pass?'Integrated generated fixture checks passed':'STOPPED — integrated fixture';
 detail.textContent=pass?'18 screen scenarios, protected file lock/unlock, local activity, actual relaunch and recovery verified. Send a screenshot and the sanitized receipt for independent review. NOT a normal-app release qualification.':'Keep this fixture installed. No hardware PASS recorded. Send a screenshot of the stopped stage: '+(record.failureStage||'unknown');
 const evidence=document.getElementById('evidence');evidence.hidden=false;
 evidence.textContent=(receiptHash?'Receipt SHA-256: '+receiptHash+'\n':'')+JSON.stringify(record,null,2);
}
async function start(){
 if(busy)return;busy=true;run.hidden=true;
 const base={schemaVersion:1,scope:'INTEGRATED_GENERATED_PHYSICAL_FIXTURE',sourceCommit:__SOURCE__,buildNumber:__BUILD__,signingEligible:false,releaseReady:false};
 try {
  stage='device';
  if((await realNative.probe()).simulator!==false)throw Error('Physical device required');
  const binding=await native('binding');assert.equal(binding.sourceCommit,__SOURCE__);assert.equal(binding.buildNumber,__BUILD__);
  const state=await native('state');
  if(state.terminal){display(state.terminal);return;}
  if(!state.hasSeed){
   stage='seed';title.textContent='Preparing isolated generated audio and journals';detail.textContent='Keep the fixture open.';
   assert.equal(await processRestart(beforeReady),null);
   title.textContent='Restart required';detail.textContent='Force-close only this fixture from the app switcher, then reopen it. Do not uninstall. SOLAPATH Staging remains untouched.';
   return;
  }
  stage='reopen';
  const proof=await native('reopen');
  title.textContent='Checking recovery from a new process';detail.textContent='Keep this fixture open.';
  const recovered=await processRestart(()=>{throw Error('Unexpected first process');});
  assert.ok(recovered);
  assert.equal(recovered.firstPid,proof.restart.first.pid);
  assert.equal(recovered.secondPid,proof.restart.second.pid);
  assert.equal(recovered.firstProcess,proof.restart.first.nonce);
  assert.equal(recovered.secondProcess,proof.restart.second.nonce);
  const recoveryProof=recovery(recovered);
  stage='screens';
  const passedCases=await runCases((n)=>{title.textContent='Checking screens • '+(n+1)+' of 18';detail.textContent='Keep this fixture open. The screens are operated automatically.';});
  assert.equal(passedCases.length,18);
  assert.equal(new Set(passedCases).size,18);
  const last=await realNative.probe();assert.equal(last.temporaryFiles,0);assert.equal(last.pendingUploads,0);
  const report={...base,...binding,status:'PHYSICAL_FIXTURE_TEST_PASS',simulator:false,preparation:proof.seed.preparation,lock:proof.seed.lock,unlock:proof.seed.unlock,localShare:proof.seed.localShare,restart:proof.restart,recovery:recoveryProof,passedCases,
    boundaries:{generatedOnly:true,actualShippingBridge:true,actualIndexedDB:true,nativeSplitting:true,simulatedServices:true,interceptedTransport:true,realProviderCalls:0,microphoneCalls:0,externalShareCalls:0,actualAccountDeletion:false,normalAppReleaseQualified:false}};
  stage='saveReceipt';
  const result=await realNative.probe({physicalPhase:'terminal',report:JSON.stringify(report)});
  display(report,result.receiptSha256);
 }catch{
  const record={...base,status:'STOPPED',failureStage:stage};
  try{const result=await realNative.probe({physicalPhase:'terminal',report:JSON.stringify(record)});display(record,result.receiptSha256);}
  catch{display(record);detail.textContent+=' Receipt could not be saved.';}
 }
}
run.hidden=true;
realNative.probe().then(async result=>{
 if(result.simulator!==false){
  title.textContent='Physical iPhone required';detail.textContent='Simulator cannot produce a physical receipt.';
  for(const phase of ['binding','prepared','lock','localActivity','persistReady','reopen','terminal']){
   let rejected=false;try{await native(phase);}catch{rejected=true;}assert.equal(rejected,true);
  }
  let restartRejected=false;try{await realNative.probe({restartPhase:'state'});}catch{restartRejected=true;}assert.equal(restartRejected,true);
  await realNative.probe({physicalPhase:'simulatorBoundary',status:'ALL_PHYSICAL_PHASES_REJECTED'});
  return;
 }
 const state=await native('state');
 if(state.terminal){display(state.terminal);return;}
 // New process resumes automatically; first run requires deliberate selection.
 if(state.hasSeed){void start();return;}
 title.textContent='Ready — integrated generated fixture';
 detail.textContent='Run the isolated check. It uses generated audio and synthetic accounts only.';
 run.textContent='Prepare generated audio';run.hidden=false;run.onclick=()=>void start();
}).catch(()=>{title.textContent='STOPPED — fixture unavailable';detail.textContent='Keep this build installed for review.';});
