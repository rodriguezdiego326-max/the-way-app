// Render only for a supervised device run. The original rollback applies unchanged.
import {readFileSync} from 'node:fs';
import {cancelId,clips,check} from './fixtures.mjs';
import {render} from '../../subscriptions/transcription-cleanup/hosted/direct-edge.mjs';
export function deviceSQL(){
 const original=readFileSync(new URL('../../subscriptions/transcription-cleanup/hosted/direct-install.sql',import.meta.url),'utf8');
 const end="using (private.a17_probe_allowed(auth.uid(),job::text));";
 check(original.includes(end)&&original.includes("'"+clips[0].id+"'"));
 return original.replace("'"+clips[0].id+"'","'"+cancelId+"','"+clips[0].id+"'")
  .replace(end,"using (job <> '"+cancelId+"'::uuid and private.a17_probe_allowed(auth.uid(),job::text));");
}
export function deviceWindow(expiry){
 const edge=render(expiry);
 check(!edge.includes(cancelId));
 const close=new Date(expiry).toISOString();
 const open=new Date(Math.min(Date.now()+180000,Date.parse(close))).toISOString();
 return {edge,sql:deviceSQL().replace('__OPEN_UNTIL__',open).replace('__CLOSE_AT__',close)};
}
