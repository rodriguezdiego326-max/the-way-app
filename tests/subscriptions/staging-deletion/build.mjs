// Offline staging deployment package. Never edits the tracked production handler.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const read = name=>readFileSync(new URL(name,import.meta.url),'utf8');
export const digest = content=>createHash('sha256').update(content).digest('hex');

export function assemble() {
  const original=read('../../../supabase/functions/delete-account/index.ts');
  assert.equal(digest(original),'ae22ff351c6db2c3f183528c99bd098a7a297efc4efc0b088553e2f0d894e6c7');
  const handler=original.replace('import "jsr:@supabase/functions-js/edge-runtime.d.ts";','import {verifyActive} from "./verify-active.ts";')
    .replace('npm:@supabase/supabase-js@2"', 'npm:@supabase/supabase-js@2.57.4"')
    .replace('Deno.serve(async (req: Request) => {','export async function handle(req: Request) {')
    .replace('Deno.serve(async (req) => {','export async function handle(req: Request) {')
    .replace('  const token =',`  if (Deno.env.get('SUPABASE_URL') !== 'https://axlfbhiedcrefyffmfvs.supabase.co') {
    return json({ok:false,error:"unavailable"},503);
  }

  const token =`)
    .replace('    const appVersion =',`    // Only admin-created deletion fixtures in this one project. Client-editable
    // user_metadata, request IDs and client-supplied roles grant no access.
    if (userData.user?.app_metadata?.solapath_fixture !== 'deletion-v1' ||
        !userData.user.email?.endsWith('@example.invalid') ||
        !await verifyActive(admin,token,userId)) return json({ok:false,error:'unauthorized'},401);

    const appVersion =`)
    .replace(/\}\);\s*$/,'}\nDeno.serve(handle);\n');
  for(const part of ['export async function handle','Deno.serve(handle)','!await verifyActive','axlfbhiedcrefyffmfvs','app_metadata?.solapath_fixture']) assert.ok(handler.includes(part));
  return {
    'delete-account':{'index.ts':handler,'verify-active.ts':read('verify-active.ts')},
    'staging-deletion-rehearsal':{'index.ts':read('launcher.ts'),'exercise.ts':read('exercise.ts'),'households.ts':read('households.ts')},
  };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const out=process.argv[2];
  assert.ok(isAbsolute(out));
  mkdirSync(out,{recursive:true});
  assert.ok(relative(realpathSync(fileURLToPath(new URL('../../../',import.meta.url))),realpathSync(out)).startsWith('../'));
  for (const [slug,files] of Object.entries(assemble())) {
    mkdirSync(resolve(out,slug));
    for(const [name,content] of Object.entries(files)){
      writeFileSync(resolve(out,slug,name),content,{flag:'wx'});
      console.log(slug+'/'+name,digest(content));
    }
  }
}
