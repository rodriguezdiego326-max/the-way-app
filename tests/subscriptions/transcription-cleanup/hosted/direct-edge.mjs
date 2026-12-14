// Generate the temporary staging handler from the app's real provider path.
// No runner API key or relay. Pass a short UTC expiry at deployment.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
export function render(expiry) {
  const end=Date.parse(expiry);
  assert.ok(end>Date.now() && end<=Date.now()+30*60_000);
  const src=readFileSync('supabase/functions/transcribe-sermon-part/index.ts','utf8');
  assert.ok(src.includes('Deno.env.get("OPENAI_API_KEY")'));
  const code=src.replace('OPENAI_API_KEY','A17_OPENAI_API_KEY').replaceAll('"sermon_transcripts"','"a17_probe_jobs"')
    .replaceAll('"sermon_transcript_parts"','"a17_probe_parts"')
    .replace('const MAX_PART_BYTES = 6_000_000;', 'const MAX_PART_BYTES = 65536;')
    .replace('const OPENAI_TIMEOUT_MS = 170_000;', 'const OPENAI_TIMEOUT_MS = 30000;')
    .replace(/    const serviceKey = .*\n/,'')
    .replace('!supabaseUrl || !anonKey || !serviceKey || !openaiKey',
      'supabaseUrl !== "https://axlfbhiedcrefyffmfvs.supabase.co" || !anonKey || !openaiKey || Date.now() >= '+end)
    .replace(/    const admin = createClient[^]+?    \}\);/, '    const admin = userClient;')
    .replace('if (!input) return',`const allowed: Record<string,string> = {
      "ea6d928b-e606-42af-970e-f6214ec4d8e1":"70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6",
      "ea6d928b-e606-42af-970e-f6214ec4d8e2":"74952bb742c0d149ac9c057d45935236eb2bb049162bd09f792b6cc8d1150130"
    };
    if (!input || user.id!=="86282b29-ff25-40d3-a971-19405976320d" || !allowed[input.jobId] ||
        input.partCount!==1 || input.previousTail || input.recordingId!=="test-"+input.jobId) return`)
    .replace('    const form = new FormData();',`    const bytes=await audio.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    if (digest!==allowed[input.jobId] || MODEL!=="gpt-transcribe") return json({error:"fixture"},400);
    const form = new FormData();`)
    .replace('    let openaiResponse: Response;',`    // An ambiguous network outcome consumes this slot too.
    const {error: claimed}=await userClient.from("a17_direct_slots").insert({job:input.jobId});
    if (claimed || Date.now() >= ${end}) return json({error:"slot_unavailable"},409);
    let openaiResponse: Response;`)
    .replace('method: "POST",','method: "POST", redirect: "error",')
    .replace('return json({ partIndex: input.partIndex, text: saved.text, reused: saved.text !== text });',
      'return json({ partIndex: input.partIndex, text: saved.text, reused: saved.text !== text, providerStatus: openaiResponse.status });');
  for(const part of ['const admin = userClient;', 'await crypto.subtle.digest', 'a17_direct_slots','redirect: "error"', 'OPENAI_API_KEY','providerStatus: openaiResponse.status','supabaseUrl !==','allowed[input.jobId]']) assert.ok(code.includes(part),part);
  assert.equal(code.match(/fetch\(/g)?.length,1);
  assert.ok(code.includes('fetch("https://api.openai.com/v1/audio/transcriptions"'));
  assert.doesNotMatch(code,/SERVICE_ROLE|serviceKey|a17_ai_relay|\.from\("sermon_/);
  return code;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) process.stdout.write(render(process.argv[2]));
