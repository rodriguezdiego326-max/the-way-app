// Single-run controller. Dependencies are explicit so the actual state machine
// can be exercised against a simulated Apple service without any network.
import {verifyCandidate,verifyPriorInventory,exactAssignment,relationship} from '../delivery/delivery-guards.mjs';
import {verifyScreenshotUpload,BUILD,PRIOR_BUILD} from './contract.mjs';
const need=(ok,why)=>{if(!ok)throw Error(why)};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export function completeUpload(rows,buildNumber,started,now,candidateId){
 need(Array.isArray(rows)&&rows.length<=1,'ambiguous_upload_record');
 if(!rows.length)return false;
 const row=rows[0],a=row?.attributes;
 need(row.type==='buildUploads'&&uuid(row.id)&&a?.cfBundleVersion===String(buildNumber)&&a.cfBundleShortVersionString==='0.3.1'&&a.platform==='IOS','wrong_upload_record');
 const state=typeof a.state==='string'?a.state:a.state?.state;
 need(['AWAITING_UPLOAD','PROCESSING','COMPLETE','FAILED'].includes(state)&&state!=='FAILED','upload_processing_failed');
 if(state!=='COMPLETE')return false;
 const t=Date.parse(a.uploadedDate);
 need(Number.isFinite(t)&&t>=started-60000&&t<=now+60000,'wrong_upload_record_time');
 // Require the exact build relation; missing linking evidence is a blocker.
 const linked=row.relationships?.build?.data;
 need(linked?.type==='builds'&&linked.id===candidateId,'upload_build_link_mismatch');
 return true;
}
export async function runOneAttempt({before,signed,ipaSha,source,deadline,},deps){
 const {now,sleep,journal,preflight,publish,inventory,details,uploads,assign,verifyPrior=verifyPriorInventory}=deps;
 need(before.proposedBuild===BUILD&&before.highest===PRIOR_BUILD&&Number.isSafeInteger(deadline)&&deadline>now(),'wrong_reviewed_window');
 const after=await preflight();
 const approval=verifyScreenshotUpload(before,after,signed,ipaSha,source);
 need(now()+6*60000<deadline,'insufficient_delivery_window');
 const started=now();
 const upload={...approval,priorBuild:before.priorBuild,uploadStartedAt:new Date(started).toISOString()};
 // A failure/timeout of either mutation is reconciled read-only; never reissue.
 await journal('upload-attempt',upload);
 try{await publish()}catch{return {status:'UPLOAD_UNCERTAIN_READ_ONLY_RECONCILIATION_REQUIRED',uploaded:false,assignmentAttempted:false};}
 await journal('upload-accepted',upload);
 let attempted=false, id=null, last='NOT_LISTED';
 while(now()+2000<deadline){
  const current=await inventory();
  const candidates=current.builds.filter(x=>x.attributes?.version===String(approval.buildNumber));
  need(candidates.length<=1,'ambiguous_processed_build');
  const candidate=candidates[0];
  if(!candidate){
   verifyPrior(current,before,undefined);
  }else{
   need(uuid(candidate.id)&&(!id||candidate.id===id),'processed_build_identity_drift');
   id=candidate.id;
   const relation=verifyPrior(current,before,id);
   last=candidate.attributes.processingState;
   need(!['FAILED','INVALID'].includes(last),'apple_processing_failed');
   if(last==='VALID'){
    const d=await details(id);
    verifyCandidate(candidate,d,upload,now());
    if(await completeUpload(await uploads(),approval.buildNumber,started,now(),id)){
     if(relation.alreadyAssigned&&d.beta.attributes.internalBuildState==='IN_BETA_TESTING'){
      const out={status:'OWNER_STAGING_SCREENSHOT_AVAILABLE',sourceCommit:source,buildNumber:approval.buildNumber,buildId:id,ipaSha256:ipaSha,uploaded:true,assignmentAttempted:attempted,ownerCount:1,purpose:"SCREENSHOT_ONLY",physicalQualified:false};
      await journal('delivery-confirmed',out);return out;
     }
     if(!relation.alreadyAssigned&&!attempted){
      // Read again immediately before assignment, rechecking the prior inventory
      // and the exact candidate and upload evidence; never change testers/groups.
      const fresh=await inventory(), rows=fresh.builds.filter(x=>x.attributes?.version===String(approval.buildNumber));
      need(rows.length===1&&rows[0].id===id,'processed_build_identity_drift');
      const scope=verifyPrior(fresh,before,id);
      const d2=await details(id);
      verifyCandidate(rows[0],d2,upload,now());
      need(completeUpload(await uploads(),approval.buildNumber,started,now(),id),'upload_link_no_longer_complete');
      if(!scope.alreadyAssigned){
       need(now()+30000<deadline,'insufficient_assignment_window');
       const body={data:[{type:'builds',id}]};exactAssignment(relationship,'POST',body,id,false,attempted);
       attempted=true;await journal('assignment-attempt',{buildId:id,group:relationship,sourceCommit:source});
       try{await assign(relationship,body,id)}catch{/* readback only */}
      }
     }
    }
   }
  }
  await sleep(Math.min(11000,Math.max(1,deadline-now()-2000)));
 }
 const out={status:attempted?'OWNER_ASSIGNMENT_UNVERIFIED':'OWNER_BUILD_PROCESSING_UNVERIFIED',buildNumber:approval.buildNumber,buildId:id,processingState:last,uploaded:true,assignmentAttempted:attempted,purpose:"SCREENSHOT_ONLY",physicalQualified:false};
 await journal('delivery-pending',out);return out;
}
