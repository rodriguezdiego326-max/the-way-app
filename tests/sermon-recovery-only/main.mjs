import {runCases} from '../sermon-screen-device/suite.mjs';
import {processRestart} from './restart.mjs';
import {realNative} from '../sermon-screen-device/native-boundary.mjs';
const title=document.getElementById('title'),detail=document.getElementById('detail'),run=document.getElementById('run');
document.getElementById('version').textContent='Build '+__BUILD__+' • '+__SOURCE__.slice(0,7);
const blocked=()=>{throw Error('Network access is disabled in this device check');};
window.fetch=blocked;window.XMLHttpRequest=blocked;window.WebSocket=blocked;window.EventSource=blocked;
let busy=false;
async function start(){
 if(busy)return;busy=true;run.hidden=true;
 let passed=[],status='STOPPED',completedCaseCount=0,currentCase='',failureMessage='',restartProof=null;
 try{
  if(!(await realNative.probe()).simulator)throw Error('Recovery-only fixture requires simulator');
  {
   currentCase='two-process recovery';
   title.textContent='Checking restart recovery';
   restartProof=await processRestart();
   if(!restartProof){title.textContent='Waiting for simulator termination';return;}
  }
  passed=await runCases((n,name)=>{completedCaseCount=n;currentCase=name;title.textContent='Checking screens • '+(n+1)+' of 18';detail.textContent='Keep this app open. The screens below are operated automatically.';});
  const native=await realNative.probe();
  if(native.temporaryFiles!==0||native.pendingUploads!==0)throw Error('Final native cleanup incomplete');
  status='RECOVERY_ONLY_PASS';completedCaseCount=passed.length;title.textContent='Simulator recovery-only checks passed';detail.textContent='Export refused by strict protection gate; NOT hardware, integrated export, signing or release qualification.';
 }catch(error){failureMessage=String(error?.message||'check_failed').slice(0,1200);title.textContent='Screen check stopped • '+(completedCaseCount+1);detail.textContent='Send a screenshot of this result. Keep this build installed while the saved test evidence is reviewed.';}
 document.getElementById('root').replaceChildren();
 const report={schemaVersion:1,qualificationScope:"SIMULATOR_RECOVERY_ONLY",exportProtectionQualified:false,signingEligible:false,releaseReady:false,status,sourceCommit:__SOURCE__,buildNumber:__BUILD__,passedCases:passed,completedCaseCount,currentCase,failureMessage,simulator:(await realNative.probe()).simulator,
  processRestart:restartProof,realProviderCalls:0,simulatedServices:true,simulatedUploadTransport:true,nativeSplitting:true,actualIndexedDB:true,
  completedAt:new Date().toISOString()};
 try{await realNative.probe({report:JSON.stringify(report)});}catch{title.textContent='Result could not be saved';}
}
run.addEventListener('click',start);
run.hidden=true;realNative.probe().then(native=>{if(native.simulator)void start();else{title.textContent='Simulator only';detail.textContent='Not an installable owner test build.';}});
