import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PROJECT = 'axlfbhiedcrefyffmfvs';
export const ORIGIN = `https://${PROJECT}.supabase.co`;
export const ACTOR = '86282b29-ff25-40d3-a971-19405976320d';
export const ENDPOINT = 'generate-sermon-insights';
export const STAGING_OPENAI_SECRET = 'SOLAPATH_STAGING_INSIGHTS_OPENAI_API_KEY';
export const TITLE = 'Generated Staging Sermon';
export const FIXTURES = {
  English: 'This generated sermon exercise reflects on patience and kindness. A family listens to a neighbor, shares a meal, and chooses to respond gently during a disagreement. The speaker encourages returning to the passage and considering one concrete act of care during the coming week.',
  Spanish: 'Este ejercicio de sermón generado reflexiona sobre la paciencia y la bondad. Una familia escucha a un vecino, comparte una comida y decide responder con amabilidad durante un desacuerdo. El orador anima a volver al pasaje y considerar un acto concreto de cuidado durante la semana.',
};
const HANDLER_SHA256 = '82349597668d422ddbf46eede171648f8d55c2c83b2d713e82f59ce1cbd06f4b';

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Base Insights source changed');
  return source.replace(before, () => after);
}

export function stagingBundle(source) {
  if (createHash('sha256').update(source).digest('hex') !== HANDLER_SHA256) {
    throw new Error('Expected exact qualified Insights handler');
  }
  const configuration = [
    'const STAGING_ORIGIN = ' + JSON.stringify(ORIGIN) + ';',
    'const STAGING_ACTOR = ' + JSON.stringify(ACTOR) + ';',
    'const STAGING_TITLE = ' + JSON.stringify(TITLE) + ';',
    'const STAGING_FIXTURES = ' + JSON.stringify(FIXTURES) + ';',
  ].join('\n');
  source = replaceOnce(source, 'const corsHeaders = {', configuration + '\n\nconst corsHeaders = {');
  source = replaceOnce(source,
    '    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";',
    '    if (supabaseUrl !== STAGING_ORIGIN) return json({ error: "wrong_project" }, 503);\n' +
    '    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";');
  source = replaceOnce(source, 'Deno.env.get("OPENAI_API_KEY")', `Deno.env.get(${JSON.stringify(STAGING_OPENAI_SECRET)})`);
  source = replaceOnce(source, 'if (!supabaseUrl || !anonKey || !openaiKey)', 'if (!supabaseUrl || !anonKey)');
  source = replaceOnce(source, '    const model = getOpenAIModel();', `
    if (userData.user.id !== STAGING_ACTOR) return json({ error: "fixture_owner_required" }, 403);
    if (input.transcript !== STAGING_FIXTURES[input.responseLanguage] || input.title !== STAGING_TITLE ||
        input.preacher !== null || input.serviceName !== null) return json({ error: "generated_fixture_required" }, 400);
    if (!openaiKey) return json({ error: "staging_provider_unconfigured" }, 503);
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceRole) return json({ error: "not_configured" }, 503);
    const model = "gpt-6-luna";
    const providerBody = JSON.stringify({
      model,
      store: false,
      service_tier: "default",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserMessage(input) },
      ],
      response_format: { type: "json_schema", json_schema: INSIGHTS_SCHEMA },
      max_completion_tokens: 2000,
      reasoning_effort: "none",
    });
    if (new TextEncoder().encode(providerBody).byteLength > 10_000) {
      return json({ error: "staging_budget_guard" }, 503);
    }
    const gate = createClient(STAGING_ORIGIN, serviceRole, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: slot, error: claimError } = await gate.rpc("claim_staging_insights_replacement_sample", {
      sample_language: input.responseLanguage,
    });
    if (claimError) return json({ error: "staging_gate_unavailable" }, 503);
    if (slot !== true) return json({ error: "staging_slot_closed" }, 409);
`.trimEnd());
  const bodyStart = '        body: JSON.stringify({\n';
  const bodyEnd = '        redirect: "error",';
  const start = source.indexOf(bodyStart);
  const end = source.indexOf(bodyEnd);
  if (start < 0 || end < start) throw new Error('Expected sole provider request body');
  return source.slice(0, start) + '        body: providerBody,\n' + source.slice(end);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const source = readFileSync('supabase/functions/generate-sermon-insights/index.ts', 'utf8');
  process.stdout.write(stagingBundle(source));
}
