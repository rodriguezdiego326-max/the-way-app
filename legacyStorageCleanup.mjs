// REVIEW-ONLY: no credentials, no network initialization, no evidence signing.
// The authorized deletion worker MUST independently establish and re-read the
// persistent closure and writer-fence facts. These typed ports are NOT proof
// of its identity; no production implementation or worker grant exists here.
export const BUCKET = 'sermon-transcription-temp';
export const LIMIT = 100;
export const MAX_OBJECTS = 1200;
export const MAX_CALLS = 2200;
export const BATCH_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JOB_UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const PART = /^part-(?:[0-9]|10|11)\.m4a$/;
                                                                                
                                          
                  
                          
                            
                                     
                            
                          
                                     
                            
   
                                  
                                              
                                                
                                                     
                                                   
   
                                                                   
                                  
                                                                          
                                                                            
                                                     
                                                                         
                                                                         
                                                                           
                                                                                              
 
                              
                                                                      
                                                                         
                                                                                
                                                                              
                                                     
 
                           
                                                                                                                                       
                                                                                             
                                                                      
class Hold extends Error {          reason            ; constructor(reason            ) { super(reason); this.reason=reason; } }
function requireCondition(x         , reason            )            { if (!x) throw new Hold(reason); }
function validScope(scope       )          {
  return !!scope && [scope.owner,scope.closure,scope.lease].every(x=>typeof x==='string'&&UUID.test(x));
}
function sameScope(a       , b       )          {
  return a.owner === b.owner && a.closure === b.closure && a.lease === b.lease;
}
function canonicalPath(owner        , name        )          {
  if (typeof name !== 'string') return false;
  const components=name.split('/');
  return components.length===3 && components[0]===owner && JOB_UUID.test(components[1]) && PART.test(components[2]);
}
function canonicalRow(scope       , row           )          {
  if (!row || typeof row.id!=='string' || !UUID.test(row.id) || row.bucket_id!==BUCKET || !canonicalPath(scope.owner,row.name)) return false;
  // Either ownership field can be NULL; at least one must independently
  // identify the target. Conflicts or service-owned/unknown rows are HOLD.
  if (!((row.owner===scope.owner || row.owner_id===scope.owner) &&
        (row.owner===null || row.owner===scope.owner) &&
        (row.owner_id===null || row.owner_id===scope.owner))) return false;
  // Deleting current objects is NOT version/history erasure.
  return row.is_versioned===false && row.is_delete_marker===false &&
    row.archived_at===null && (row.version===null || typeof row.version==='string');
}
function key(row           )         {
  // Include version and identity: a replacement between reads is not trusted.
  return JSON.stringify([row.id,row.bucket_id,row.name,row.owner,row.owner_id,row.version,row.archived_at,row.is_versioned,row.is_delete_marker]);
}
function sameMaps(a                       , b                       )          {
  return a.size===b.size && [...a].every(([path,row])=>b.has(path) && key(b.get(path) )===key(row));
}
export async function cleanupLegacyStorage(scope       , read                 , storage             )                         {
  let acknowledged=0, calls=0;
  const pending=(reason            )               =>({status:'pending',reason,acknowledged});
  try {
    requireCondition(validScope(scope),'scope');
    const budget=()=>{requireCondition(++calls<=MAX_CALLS,'limit');};
    const admit=async()=>{
      budget();
      const a=await read.admission(scope);
      requireCondition(a && sameScope(a,scope) && a.state==='fenced' &&
        a.legacyPathOnly===true && a.allWritersFenced===true &&
        a.providerOperationsSettled===true && a.multipartSettled===true &&
        a.exportsSettled===true && a.unversionedScopeQualified===true &&
        a.soleLeaseCurrent===true,'admission');
    };
    const inventory=async()=>{
      budget();
      const v=await read.inventory(scope,MAX_OBJECTS+1);
      requireCondition(v && v.complete===true && Array.isArray(v.rows),'inventory');
      requireCondition(v.rows.length<=MAX_OBJECTS,'limit');
      const map=new Map                  (), ids=new Set        ();
      for(const row of v.rows){
        requireCondition(canonicalRow(scope,row),'inventory');
        requireCondition(!map.has(row.name)&&!ids.has(row.id),'inventory');
        ids.add(row.id);map.set(row.name,row);
      }
      return map;
    };
    const listFolder=async(folder        )                  =>{
      const out         =[],seen=new Set        ();
      for(;;){
        budget();
        let page          ;
        try { page=await storage.list(folder,out.length,LIMIT); } catch { throw new Hold('api'); }
        requireCondition(Array.isArray(page)&&page.length<=LIMIT,'api');
        if(page.length===0) return out;
        for(const row of page){
          requireCondition(!!row && typeof row.name==='string' && row.name.length>0 &&
            (row.id===null || (typeof row.id==='string'&&UUID.test(row.id))) &&
            !seen.has(row.name),'api');
          // Never rely on a short page; some servers enforce a lower cap.
          seen.add(row.name);out.push(row);
          requireCondition(out.length<=MAX_OBJECTS,'limit');
        }
      }
    };
    const listAll=async()=>{
      const map=new Map               ();
      const jobs=await listFolder(scope.owner);
      for(const job of jobs) {
        requireCondition(job.id===null&&JOB_UUID.test(job.name),'inventory');
        const prefix=scope.owner+'/'+job.name;
        const parts=await listFolder(prefix);
        for(const part of parts){
          requireCondition(part.id!==null&&PART.test(part.name),'inventory');
          const path=prefix+'/'+part.name;
          requireCondition(!map.has(path),'api');
          map.set(path,part.id);
          requireCondition(map.size<=MAX_OBJECTS,'limit');
        }
        // Empty folders can be a race, directory marker or stale listing.
        requireCondition(parts.length>0,'drift');
      }
      return map;
    };
    const agree=(rows                      , listing                   )=>{
      requireCondition(rows.size===listing.size &&
        [...rows].every(([p,r])=>listing.get(p)===r.id),'drift');
    };
    // All discovery happens before any destructive request.
    await admit();
    const initial=await inventory();
    agree(initial,await listAll());
    await admit();
    const remaining=new Map(initial);
    const paths=[...initial.keys()].sort();
    for(let i=0;i<paths.length;i+=BATCH_SIZE){
      await admit();
      const now=await inventory();
      requireCondition(sameMaps(remaining,now),'drift');
      const batch=paths.slice(i,i+BATCH_SIZE);
      requireCondition(batch.every(path=>canonicalPath(scope.owner,path)&&remaining.has(path)),'scope');
      await admit();
      budget();
      // Error/timeout can follow a partial or complete commit. No automatic retry,
      // no transition or observation submission from this process.
      let ok=false;
      try{ok=await storage.remove(batch);}catch{throw new Hold('ambiguous');}
      requireCondition(ok===true,'ambiguous');
      acknowledged+=batch.length;
      for(const path of batch)remaining.delete(path);
      const post=await inventory();
      requireCondition(sameMaps(remaining,post),'drift');
    }
    await admit();
    const final=await inventory();
    requireCondition(final.size===0,'drift');
    agree(final,await listAll());
    await admit();
    // Final independent metadata read is necessary because API listing alone
    // cannot prove versions, backing-file/provider absence or other buckets.
    requireCondition((await inventory()).size===0,'drift');
    return {status:'legacy-metadata-empty',acknowledged,independentlyConfirmed:false};
  } catch(err) {
    return pending(err instanceof Hold ? err.reason : 'unexpected');
  }
}
