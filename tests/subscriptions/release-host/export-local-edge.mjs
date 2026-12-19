import {build} from 'esbuild';
import assert from 'node:assert/strict';
const source=(await build({entryPoints:['supabase/functions/memory-retrieval/index.ts'],write:false,platform:'neutral',
 format:'esm',bundle:true,plugins:[{name:'runtime-types',setup(ctx){
  ctx.onResolve({filter:/^jsr:@supabase\/functions-js\/edge-runtime\.d\.ts$/},()=>({path:'types',namespace:'local'}));
  ctx.onLoad({filter:/.*/,namespace:'local'},()=>({contents:''}));
 }}]})).outputFiles[0].text;
assert.doesNotMatch(source,/SERVICE_ROLE|https:\/\//);
process.stdout.write(`
if(!/^http:\\/\\/(?:kong|supabase_kong_(?:export|ask)local[0-9]+):8000$/.test(Deno.env.get("SUPABASE_URL")||""))throw Error("local stack required");
`+source);
