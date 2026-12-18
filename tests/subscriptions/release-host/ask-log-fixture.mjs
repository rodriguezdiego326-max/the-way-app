import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Reuse the actual column types and defaults. Never install the legacy client
// policies. Only the two explicit write projections are granted in the fixture.
const legacy=readFileSync('supabase/migrations/20260819032858_phase7_production_schema.sql','utf8');
export const logTables={
 ai_usage_log:'provider,model,input_tokens,output_tokens,retrieval_operations,request_latency_ms,success,error_code',
 audit_trail:'query_id,model_version,retrieved_source_ids,validators_passed,validators_failed,response_version,provider,confidence_state,source_unavailable,warnings'
};
export function prepareLogs(sql){
 for(const [name,columns] of Object.entries(logTables)){
  const prefix='CREATE TABLE IF NOT EXISTS '+name+' (';
  const start=legacy.indexOf(prefix);
  assert.ok(start>=0&&start===legacy.lastIndexOf(prefix));
  const end=legacy.indexOf(');',start);
  assert.ok(end>start);
  sql(`set search_path=public;
   ${legacy.slice(start,end+2).replace('IF NOT EXISTS ','')}
   alter table public.${name} enable row level security;
   revoke all on public.${name} from public,anon,authenticated,service_role;
   grant insert(${columns}) on public.${name} to service_role;`);
 }
}
