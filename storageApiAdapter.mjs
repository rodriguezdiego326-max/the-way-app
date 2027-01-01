import { BUCKET, LIMIT, BATCH_SIZE,                               } from './legacyStorageCleanup.mjs';

// Construct only from a separately admitted scoped server dependency.
// No Supabase key, client initialization, external URL or service-role grant here.
                                                  
               
                                                                                                                         
                                             
  
                                                                           
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JOB_UUID=/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const PART=/^part-(?:[0-9]|10|11)\.m4a$/;
export function createLegacyStoragePort(client                       , owner        )              {
  if(typeof owner!=='string'||!UUID.test(owner)) throw new Error('invalid owner');
  const scopedFolder=(folder       )=>{if(typeof folder!=='string')return false;const p=folder.split('/');return p[0]===owner&&(p.length===1||(p.length===2&&JOB_UUID.test(p[1])));};
  const scopedPart=(path       )=>{if(typeof path!=='string')return false;const p=path.split('/');return p.length===3&&p[0]===owner&&JOB_UUID.test(p[1])&&PART.test(p[2]);};
  const bucket=client.storage.from(BUCKET);
  return {
    async list(folder,offset,limit) {
      if(!scopedFolder(folder)||!Number.isSafeInteger(offset)||offset<0||limit!==LIMIT) throw new Error('invalid page');
      const result=await bucket.list(folder,{offset,limit,sortBy:{column:'name',order:'asc'}});
      if(!result||result.error||!Array.isArray(result.data)) throw new Error('listing unconfirmed');
      return result.data.map(item=>({name:item?.name,id:item?.id}))            ;
    },
    async remove(paths) {
      if(!Array.isArray(paths)||paths.length<1||paths.length>BATCH_SIZE||new Set(paths).size!==paths.length||!paths.every(scopedPart)) return false;
      const result=await bucket.remove([...paths]);
      // Acknowledgement only. SDK response must exist; controller re-reads
      // independently and never equates a transport acknowledgement with erasure.
      return !!result && result.error===null && Array.isArray(result.data);
    },
  };
}
