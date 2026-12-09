// Verify repository baseline and emitted offline assets. No network or rights
// claims. Git blob hashes identify the reviewed inventory, not source editions.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const baseline=JSON.parse(readFileSync('tests/subscriptions/scripture-asset-baseline.json','utf8'));
const root=resolve(process.argv[2]??'src/data/bible');
function enumerate(dir,prefix=''){
 return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  const path=prefix+e.name;
  if(e.isDirectory())return enumerate(resolve(dir,e.name),path+'/');
  assert.ok(e.isFile(),'non-file asset '+path);
  return [path];
 }).sort();
}
const actual=enumerate(root);
assert.equal(baseline.status,'repository_baseline_only_not_edition_or_commercial_clearance');
assert.equal(baseline.files.length,134);
assert.deepEqual(actual,baseline.files.map(f=>f.path).sort(),'Bible assets added or removed');
const report=[];
for(const row of baseline.files){
 assert.match(row.path,/^(web|rv1909)\/[a-z0-9]+\.json$/);
 const bytes=readFileSync(resolve(root,row.path));
 assert.equal(bytes.length,row.bytes,row.path+' byte count');
 const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(sha,row.gitBlobSha1,row.path+' differs from repository baseline');
 assert.equal(JSON.parse(bytes.toString('utf8')).translation,row.translation,row.path+' translation');
 report.push({path:row.path,sha256:createHash('sha256').update(bytes).digest('hex')});
}
console.log('Verified '+report.length+' assets against the pinned repository baseline; SHA-256 inventory:');
console.log(JSON.stringify(report));
