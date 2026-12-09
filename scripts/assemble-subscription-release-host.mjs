// Assemble the same reviewed policy source files into a Deno-compatible bundle.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url)),out=process.argv[2];
if(!out)throw Error('explicit_output_directory_required');
const dest=resolve(out);mkdirSync(dest,{recursive:true});
const paths=['authenticated-subscription-api','purchase-ownership-binding','reconciliation-worker','entitlement-policy','billing-grace-policy','apple-server-adapter','notification-policy','production-notification-http','entitlement-refresh-worker','production-reconciliation-coordinator'];
for(const name of paths){
 let source=readFileSync(resolve(root,'tests/subscriptions',name+'.ts'),'utf8');
 source=source.replace(/from '\.\/([a-z-]+)'/g,"from './$1.ts'")
  .replace("from '@apple/app-store-server-library'","from 'npm:@apple/app-store-server-library@3.1.0'")
  .replace("from '../../supabase/functions/apple-subscription-sandbox/appleRoot'","from './appleRoot.ts'");
 if(name==='apple-server-adapter')source="import {Buffer} from 'node:buffer';\n"+source;
 writeFileSync(resolve(dest,name+'.ts'),source);
}
writeFileSync(resolve(dest,'appleRoot.ts'),readFileSync(resolve(root,'supabase/functions/apple-subscription-sandbox/appleRoot.ts'),'utf8'));
for(const name of ['index.ts','runtime.ts','notifications.ts','worker.ts','deployment-gate.ts'])writeFileSync(resolve(dest,name),readFileSync(resolve(root,'tests/subscriptions/release-host',name),'utf8'));
