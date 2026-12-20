// Executes the actual opt-in v9 source with an explicitly supplied offline client.
import ts from 'typescript';
import {read,requireThat} from '../staging-export/hosted/model.mjs';
export function collectorFor(supabase){
 const modules=new Map([['@/lib/supabase',{supabase}]]);
 for(const name of ['sameLogin','dataExportSanitizer','dataExportPersonal','dataExportPush','dataExport','dataExportBilling','dataExportCommunity','dataExportFormerHousehold','dataExportPreferences','dataExportEmailHistory']){
  const out={},code=ts.transpileModule(read('src/lib/'+name+'.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('require','exports',code)(key=>{requireThat(modules.has(key),'source_changed');return modules.get(key);},out);modules.set(name==='sameLogin'?'./sameLogin':'@/lib/'+name,out);
 }
 return modules.get('@/lib/dataExportEmailHistory').exportAccountDataWithEmailHistory;
}
