// Offline post-delivery review only. Usage: node SCRIPT verified-controller.json
// owner-receipt.json displayed-receipt-sha256
// It does not authenticate physical iPhone hardware or unlock a release.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateDelivery} from './integrated-physical-receipts.mjs';
import {verifyPhysicalReceipt} from '../tests/sermon-integrated-physical/receipt.mjs';
const SOURCE='d621cfa5c7c450582e58898ab806230e92ebca45';
const RUN='6b21633d50f74aa395777bb2';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function verifyOwnerReceipt(controller,receipt,displayedHash){
 assert.equal(controller.codemagicBuildId,RUN);
 assert.equal(controller.buildStatus,'finished');
 const {signed,delivery}=validateDelivery(controller.signed,controller.delivery,SOURCE);
 assert.match(displayedHash,/^[0-9a-f]{64}$/);
 // Native saved JSON.stringify(report), without whitespace. Screens show a
 // pretty version of the identical object in property order. Recompact only
 // parsed owner-provided JSON; mismatches must remain a STOPPED review.
 assert.equal(digest(JSON.stringify(receipt)),displayedHash,'displayed native receipt digest mismatch');
 const b=signed.moduleBinding;
 const expected={sourceCommit:SOURCE,buildNumber:signed.buildNumber,bundleId:signed.bundleId,signedArchiveSha256:signed.ipaSha256,
  cacheSha256:b.cacheSha256,generatedModuleManifestSha256:signed.manifest.generatedModuleManifestSha256,fixtureSha256:b.fixtureSha256,expectedScreenCases:b.expectedScreenCases};
 const proof=verifyPhysicalReceipt(receipt,expected);
 return {...proof,displayedNativeReceiptSha256:displayedHash,appleBuildId:delivery.buildId,ownerScreenshotReviewRequired:true,actualHardwareAuthenticated:false,releaseReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [controllerPath,receiptPath,hash]=process.argv.slice(2);
 try{assert.equal(process.argv.length,5);console.log(JSON.stringify(verifyOwnerReceipt(JSON.parse(readFileSync(controllerPath)),JSON.parse(readFileSync(receiptPath)),hash),null,2))}
 catch{console.error('STOPPED: signed identity, receipt hash, or physical receipt structure not independently verified');process.exitCode=1}
}
