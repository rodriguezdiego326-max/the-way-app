// Produce only the guarded deletion endpoint for the ephemeral local stack.
// No hosted URL, launcher or credentials are included in the output.
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
assert.equal(require('@supabase/supabase-js/package.json').version,'2.57.4');
const contents=readFileSync(new URL('./customer-closure/index.ts',import.meta.url),'utf8')
 .replace('import "jsr:@supabase/functions-js/edge-runtime.d.ts";','')
 .replace('npm:@supabase/supabase-js@2.57.4','@supabase/supabase-js');
assert.ok(contents.includes('delete_account_for_session_v1'));
assert.doesNotMatch(contents,/solapath_fixture|example\.invalid|supabase\.co/);
const result=await build({stdin:{contents,loader:'ts',resolveDir:process.cwd()},bundle:true,
 write:false,format:'esm',platform:'browser'});
process.stdout.write(`if(!/^http:\\/\\/(?:kong|supabase_kong_(?:deletion|export)local[0-9]+):8000$/.test(Deno.env.get("SUPABASE_URL")??""))throw Error("local stack required");\n`+result.outputFiles[0].text);
