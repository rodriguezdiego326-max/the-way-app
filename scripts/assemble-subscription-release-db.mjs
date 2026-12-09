// Offline candidate assembly only. No database connection or deployment.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
const target=process.argv[2];
if(!target||!isAbsolute(target))throw Error('explicit_absolute_output_directory_required');
const dest=resolve(target);
const insideRoot=p=>{const r=relative(root,p);return r===''||(!r.startsWith('..')&&!isAbsolute(r));};
if(insideRoot(dest))throw Error('output_must_be_outside_repository');
mkdirSync(dest,{recursive:true});
if(insideRoot(realpathSync(dest)))throw Error('output_must_be_outside_repository');
const modules=[
 'entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql',
 'entitlement-refresh-planning.sql','entitlement-refresh-queue.sql','billing-grace-ledger.sql',
 'purchase-ownership-binding.sql','authenticated-subscription-api.sql','release-host/session.sql',
 'release-host/family-memberships.sql','release-host/notification-worker-controls.sql',
 'release-host/production-worker-rpc.sql','release-host/usage-family-api.sql','release-host/feature-adult-review.sql'
];
const sha=data=>createHash('sha256').update(data).digest('hex');
const records=[];
let sql='-- SOLAPATH OFFLINE CANDIDATE ONLY; NOT A TRACKED MIGRATION.\n-- Billing switches default OFF. Do not apply to a live database.\n';
for(const file of modules){
 const bytes=readFileSync(resolve(root,'tests/subscriptions',file));
 const source=bytes.toString('utf8');
 if(!source.trim()||/^\s*(?:\\|commit;|rollback;|begin;)\s*$/im.test(source)||/^\s*\\/m.test(source))throw Error('unexpected transaction or psql directive: '+file);
 records.push({file,sha256:sha(bytes),bytes:bytes.length});
 sql+='\n-- BEGIN MODULE '+file+'\n'+source+'\n-- END MODULE '+file+'\n';
}
const recovery=readFileSync(resolve(root,'tests/subscriptions/release-host/emergency-disable.sql'));
const manifest={format:1,status:'isolated_candidate_not_approved_for_deployment',modules:records,assembled:{file:'candidate.sql',sha256:sha(sql)},recovery:{file:'emergency-disable.sql',sha256:sha(recovery)}};
writeFileSync(resolve(dest,'candidate.sql'),sql,{flag:'wx'});
writeFileSync(resolve(dest,'emergency-disable.sql'),recovery,{flag:'wx'});
writeFileSync(resolve(dest,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
console.log('Assembled '+records.length+' offline candidate modules; SHA-256 '+manifest.assembled.sha256);
