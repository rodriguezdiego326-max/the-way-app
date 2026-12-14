// Build an isolated staging version of the app handler. Only the credentialed
// runner contacts the provider. The Edge runtime never receives the API key.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const src=readFileSync('supabase/functions/transcribe-sermon-part/index.ts','utf8');
const code=src.replaceAll('"sermon_transcripts"','"a17_probe_jobs"')
 .replaceAll('"sermon_transcript_parts"','"a17_probe_parts"')
 .replace(/    const serviceKey = [^]+?if \(!supabaseUrl.*?\{/, `    if (supabaseUrl !== "https://axlfbhiedcrefyffmfvs.supabase.co" || !anonKey || Date.now() >= Date.parse("2026-12-14T06:35:00Z")) {`)
 .replace(/    const admin = createClient[^]+?    \}\);/, '    const admin = userClient;')
 .replace('if (!input) return',`const allowed: Record<string,string> = {
      "ea6d928b-e606-42af-970e-f6214ec4d8e1":"70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6",
      "ea6d928b-e606-42af-970e-f6214ec4d8e2":"74952bb742c0d149ac9c057d45935236eb2bb049162bd09f792b6cc8d1150130"
    };
    if (!input || user.id!=="86282b29-ff25-40d3-a971-19405976320d" || !allowed[input.jobId] ||
        input.partCount!==1 || input.previousTail || input.recordingId!=="test-"+input.jobId) return`)
 .replace(/      openaiResponse = await fetch[^]+?      \}\);/,`      const bytes = await (form.get("file") as Blob).arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if (digest!==allowed[input.jobId] || form.get("response_format")!=="json") return json({error:"fixture"},400);
      const {error}=await userClient.from("a17_ai_relay").insert({job:input.jobId,digest,model:form.get("model")});
      if (error) return json({error:"relay_unavailable"},409);
      openaiResponse = new Response(null,{status:504});
      for(let i=0;i<48;i++){
        await new Promise(r=>setTimeout(r,900));
        const {data,error}=await userClient.from("a17_ai_relay").select("state,result").eq("job",input.jobId).single();
        if (error || data?.state==="error") break;
        if(data?.state==="done") { openaiResponse=Response.json({text:data.result});break; }
      }`);
assert.ok(code.includes('const admin = userClient;') && code.includes('await crypto.subtle.digest'));
assert.doesNotMatch(code,/SERVICE_ROLE|OPENAI_API_KEY|openaiKey|api.openai.com|serviceKey|\.from\("sermon_/);
process.stdout.write(code);
