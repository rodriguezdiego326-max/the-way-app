// Buffer privately; callers receive no rows until a final generation recheck succeeds.
export async function collectContributorExport(fetchPage, {maxRows=100000}={}) {
 const rows=[];
 let token=null, total=null;
 for(let offset=0;;offset+=250) {
  const page=await fetchPage(offset,250,token);
  if(!page || typeof page.snapshot_id!=='string' || !/^[a-f0-9]{64}$/.test(page.snapshot_id)
   || !Number.isSafeInteger(page.total) || page.total<0 || page.total>maxRows
   || !Array.isArray(page.rows)) throw new Error('invalid_export_page');
  if(token!==null && (token!==page.snapshot_id || total!==page.total)) throw new Error('export_snapshot_changed');
  token=page.snapshot_id; total=page.total;
  if(page.rows.length!==Math.min(250,total-offset)) throw new Error('incomplete_export_page');
  for(const row of page.rows) {
   if(!row || Object.keys(row).sort().join(',')!=='action,occurred_at,source_kind'
    || !['contributed','verified'].includes(row.action)
    || !['sources','source_batches','source_chunks','library_sources'].includes(row.source_kind)
    || typeof row.occurred_at!=='string' || !Number.isFinite(Date.parse(row.occurred_at))) throw new Error('invalid_export_row');
  }
  rows.push(...page.rows);
  if(rows.length===total) break;
 }
 const final=await fetchPage(0,1,token);
 if(final.snapshot_id!==token || final.total!==total) throw new Error('export_snapshot_changed');
 return {total,rows};
}
