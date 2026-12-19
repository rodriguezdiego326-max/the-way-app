// Produce only the guarded deletion endpoint for the ephemeral local stack.
// No hosted URL, launcher or credentials are included in the output.
import {assemble} from '../staging-deletion/build.mjs';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const files=assemble()['delete-account'];
const require=createRequire(import.meta.url);
assert.equal(require('@supabase/supabase-js/package.json').version,'2.57.4');
const contents=files['index.ts']
 .replace("Deno.env.get('SUPABASE_URL') !== 'https://axlfbhiedcrefyffmfvs.supabase.co'",
  "!/^http:\\/\\/(?:kong|supabase_kong_(?:deletion|export)local[0-9]+):8000$/.test(Deno.env.get('SUPABASE_URL') ?? '')")
 .replace('npm:@supabase/supabase-js@2.57.4','@supabase/supabase-js');
assert.ok(contents.includes('supabase_kong_(?:deletion|export)local')&&!contents.includes('supabase.co'));
assert.ok(contents.includes('!await verifyActive')&&contents.includes('deletion-v1'));
const result=await build({stdin:{contents,loader:'ts',resolveDir:process.cwd()},bundle:true,
 write:false,format:'esm',platform:'browser',plugins:[{name:'verified-session',setup(b){
  b.onResolve({filter:/^\.\/verify-active\.ts$/},()=>({path:'guard',namespace:'local'}));
  b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:files['verify-active.ts'],loader:'ts'}));
 }}]});
const source=result.outputFiles[0].text;
assert.doesNotMatch(source,/axlfbhiedcrefyffmfvs/);
process.stdout.write(source);
