import {registerPlugin} from '@capacitor/core';
const probe=registerPlugin('SermonRecorder');
const $=id=>document.getElementById(id);
let pending=false, timer;
function render(r){
 $('status').textContent=r.status==='PASS'?'DEVICE CHECK PASSED':r.status.replaceAll('_',' ');
 $('identity').textContent=`Build ${r.buildNumber} · ${r.sourceCommit.slice(0,7)}`;
 $('count').textContent=`${Object.values(r.checks||{}).filter(Boolean).length} verified checks · Physical-device result: ${r.deviceQualified?'PASS':'pending'}`;
 $('action').hidden=true;$('restart').hidden=!['stopped','deviceRequired'].includes(r.stage);
 const stages={
  ready:['Checking generated copies','Keep the app open.'],
  relaunch:['Close and reopen this app','Swipe this staging app away in the app switcher, then reopen it. The check will verify that the abandoned export copy is removed and both generated originals remain intact.'],
  lock:['Check access while locked',r.lockArmed?'Lock your iPhone now. Keep it locked for about 15 seconds, then unlock and return here. If iOS ends the observation early, this check stays incomplete.':'Tap below, then lock your iPhone for about 15 seconds. A passcode must already be configured.'],
  share:['Check the share sheet','Tap below and choose Save to Files for the generated Spanish sample. Cancelling safely removes the temporary copy but does not pass the handoff check. You may delete the saved sample afterward.'],
  passed:['Protection checks passed','The generated copies passed file protection, restart cleanup, locked access and OS handoff checks. Send a screenshot of this result. This qualifies this device check only.'],
  deviceRequired:['Physical iPhone required','The simulator omitted the required protection attribute. The shipping guard stopped the export. This is not a device pass.'],
  stopped:['Check incomplete','No pass has been recorded. The check can be restarted using only its own generated files. Send a screenshot if it stops again.']};
 const [title,message]=stages[r.stage]||stages.stopped;$('title').textContent=title;$('message').textContent=message;
 $('details').textContent=r.failure||'';
 if(r.stage==='lock'&&!r.lockArmed){$('action').hidden=false;$('action').textContent='Start lock check';$('action').onclick=()=>act('armLock');}
 if(r.stage==='share'){$('action').hidden=false;$('action').textContent='Share generated sample';$('action').onclick=()=>act('share');}
 $('restart').onclick=()=>act('restart');
}
async function act(method){if(pending)return;pending=true;$('action').disabled=true;$('restart').disabled=true;
 try{render(await probe[method]());}catch{$('action').hidden=true;$('restart').hidden=true;$('count').textContent='Physical-device result: pending';$('status').textContent='INCOMPLETE';$('title').textContent='Unable to read the check';$('message').textContent='Close and reopen this staging app. No pass has been recorded.';}
 finally{pending=false;$('action').disabled=false;$('restart').disabled=false;}}
await act('status');timer=setInterval(()=>{if(!pending)act('status');},1500);
window.addEventListener('pageshow',()=>act('status'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)act('status');});
