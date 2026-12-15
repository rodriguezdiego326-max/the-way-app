import ts from 'typescript';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export const sampleJob='30000000-0000-4000-8000-000000000001';
export async function combinedExport(f,owner,peer){
 const values=new Map();
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const modules={'@/lib/supabase':{supabase:f.client},'@/lib/dataExport':{DataExportError:Error}};
 for(const name of ['transcriptionCleanupQueue','transcriptionRecoveryJournal','dataExportCleanup']){
  const code=ts.transpileModule(readFileSync('src/lib/'+name+'.ts','utf8'),
   {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const out={};
  new Function('require','exports','localStorage',code)(key=>{assert.ok(modules[key]);return modules[key];},out,storage);
  modules['@/lib/'+name]=out;
 }
 const queue=modules['@/lib/transcriptionCleanupQueue'];
 queue.rememberTerminalCleanup(storage,owner,sampleJob);
 queue.rememberTerminalCleanup(storage,peer,'30000000-0000-4000-8000-000000000002');
 const result=await modules['@/lib/dataExportCleanup'].exportWithCleanupQueue(f.collect,owner);
 assert.deepEqual(result.local_device_data,{schema_version:1,scope:'this_device_only',pending_completed_transcription_cleanup:[{job_id:sampleJob}]});
 return result;
}
