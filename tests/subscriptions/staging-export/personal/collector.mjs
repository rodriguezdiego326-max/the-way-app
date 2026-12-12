// Execute the actual checked-in collector and sanitizer with a supplied client.
// No importing the application's environment, storage, production client or UI.
import ts from 'typescript';
import {read,requireThat} from '../hosted/model.mjs';
export function collectorFor(supabase) {
  const compile = path => ts.transpileModule(read(path), {compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }}).outputText;
  const sanitizer = {};
  new Function('exports', compile('src/lib/dataExportSanitizer.ts'))(sanitizer);
  const personal = {};
  new Function('exports', compile('src/lib/dataExportPersonal.ts'))(personal);
  const collector = {};
  new Function('require', 'exports', compile('src/lib/dataExport.ts'))(name => {
    if (name === '@/lib/supabase') return {supabase};
    if (name === '@/lib/dataExportPersonal') return personal;
    requireThat(name === '@/lib/dataExportSanitizer', 'source_changed'); return sanitizer;
  }, collector);
  return collector.exportPersonalAccountData;
}
