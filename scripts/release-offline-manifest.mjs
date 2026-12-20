// Validate the entire explicit file list before starting the local runner.
// Empty lists would otherwise cause Node's automatic test discovery.
import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
const FILE=/^(scripts|tests\/subscriptions)\/(?:[a-z0-9-]+\/)*[a-z0-9-]+(?:\.test)?\.mjs$/;
export function validateOfflineSuite(root,manifest) {
  if(!manifest||manifest.schemaVersion!==1||
     manifest.scope!=='offline_only_not_live_release_qualification'||
     !Array.isArray(manifest.testFiles)||!manifest.testFiles.length||
     manifest.testFiles.some(p=>typeof p!=='string'||!p.endsWith('.mjs')||!FILE.test(p))||
     new Set(manifest.testFiles).size!==manifest.testFiles.length)
    throw Error('invalid_offline_suite');
  const canonicalRoot=realpathSync(root);
  for(const entry of manifest.testFiles){
    const expected=join(canonicalRoot,entry);
    try{
      // Reject file symlinks and symlinked parent directories. A full checkout
      // must contain every listed file before any suite is allowed to start.
      if(!lstatSync(expected).isFile()||realpathSync(expected)!==expected)
        throw Error('not_regular_file');
    }catch{
      throw Error('offline_suite_file_unavailable:'+entry);
    }
  }
  return [...manifest.testFiles];
}
