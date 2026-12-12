// The actual v4 collector; no production environment or credential storage.
import ts from 'typescript';
import {read,requireThat} from '../hosted/model.mjs';
export function collectorFor(supabase){
 const modules=new Map([['@/lib/supabase',{supabase}]]);
 for(const [name,path] of [['dataExportSanitizer','src/lib/dataExportSanitizer.ts'],['dataExportPersonal','src/lib/dataExportPersonal.ts'],['dataExportPush','src/lib/dataExportPush.ts'],['dataExport','src/lib/dataExport.ts']]){
  const out={},code=ts.transpileModule(read(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('require','exports',code)(key=>{requireThat(modules.has(key),'source_changed');return modules.get(key);},out);modules.set('@/lib/'+name,out);
 }
 return modules.get('@/lib/dataExport').exportAccountDataWithPush;
}
