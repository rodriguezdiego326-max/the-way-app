// Review package only: no database, Auth, deployment or workflow client.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,relative,join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildPushExportSchema} from './assemble-staging-push-export.mjs';
export function packagePushExport(destination){
 const dir=resolve(destination),rel=relative(resolve('.'),dir);
 assert.ok((rel==='..'||rel.startsWith('..'+sep))&&!existsSync(dir),'Choose a new directory outside the repository');
 const candidate=buildPushExportSchema();mkdirSync(dir,{mode:0o700});
 writeFileSync(join(dir,'a17-push-schema.sql'),candidate.sql,{flag:'wx',mode:0o600});
 writeFileSync(join(dir,'manifest.json'),JSON.stringify(candidate.manifest,null,2)+'\n',{flag:'wx',mode:0o600});
 return candidate.manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{assert.equal(process.argv.length,3);console.log(JSON.stringify(packagePushExport(process.argv[2])));}
 catch{console.error('Offline push export assembly failed. Nothing applied.');process.exitCode=1;}
}
