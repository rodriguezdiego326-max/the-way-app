// Require the observed real native failure. No injected protection values and no
// fallback to an unprotected export. This is not successful export qualification.
export const expectedRefusal = 'Original audio export unavailable [file_protection;missing;not_complete;not_observed]';
export async function verifyExportRefusal(native,fileName,token) {
  const proof=await native.probe();
  if(proof.simulator!==true)throw Error('Recovery-only fixture requires simulator');
  await native.probe({restartPhase:'audioExportAbsent'});
  let rejected=false;
  try{await native.prepareOriginalAudioExport({fileName,token});}catch(error){
    if(error?.message!==expectedRefusal)throw error;
    rejected=true;
  }
  if(!rejected){
    await native.cleanupOriginalAudioExport({token});
    throw Error('Protection refusal not observed; strict qualification required');
  }
  // The failed prepare must itself remove the seed, not rely on our cleanup.
  await native.probe({restartPhase:'audioExportAbsent'});
  await native.cleanupOriginalAudioExport({token});
  await native.cleanupOriginalAudioExport({token});
  await native.probe({restartPhase:'audioExportAbsent'});
}
