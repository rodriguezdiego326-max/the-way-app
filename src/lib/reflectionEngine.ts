// ============================================================
// SOLAPATH Reflection Intelligence — Build 78
// Today's Walk reflection layer.
//
// AI is the servant. Scripture is the authority.
//
// This engine wraps the existing Human Conversation Intelligence
// service (the-way-intelligence) so Today can offer a thoughtful,
// Scripture-grounded response to a user's saved reflection WITHOUT
// becoming a duplicate Ask screen.
//
// It does NOT:
// - modify the Memory Engine
// - modify Ask provider routing
// - bypass RLS
// - merge AI prose into the user's authored reflection
//
// The user's reflection is stored in walk_reflections.body.
// SOLAPATH's generated response is stored separately in
// walk_reflections.ai_response (jsonb).
// ============================================================

import { supabase } from './supabase';
import { parsePassageReference } from './passageParser';
import { fetchIntelligenceResponse } from './intelligenceService';
import { confirmAskLogin } from './ownedAskHistory';
import type { trackLogin } from './sameLogin';
import type { TodayOwnership } from './todayOwnership';
import type { StructuredTheologicalResponse } from './intelligenceTypes';
import type { Profile, WalkReflection, WalkReflectionAIResponse } from './types';

export interface ReflectionContext {
  passageReference: string;
  passageText: string | null;
  readingObjective: string | null;
  observationPrompt: string | null;
  reflectionQuestion: string | null;
}

export interface GenerateReflectionResponseArgs {
  reflection: string;
  context: ReflectionContext;
  profile: Profile | null;
  theologicalDepth: string;
  responseLanguage: 'en' | 'es';
  // Today supplies the identity captured before consent.
  turnLogin?: ReturnType<typeof trackLogin>;
  stillCurrent?: () => boolean;
}

export interface GenerateReflectionResponseResult {
  response: StructuredTheologicalResponse;
  reflectionPrompt: string;
}

const MIN_SUBSTANTIVE_LENGTH = 4;

export function isSubstantiveReflection(text: string | null | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (trimmed.length < MIN_SUBSTANTIVE_LENGTH) return false;
  // Reject inputs that are only punctuation / symbols / whitespace
  if (!/[A-Za-zÁ-úÀ-ÿÑñ]/.test(trimmed)) return false;
  return true;
}

export function reflectionContainsQuestion(text: string): boolean {
  return /\?|^(why|how|what|when|where|who|por qu|c|mo|qu|cu|dnde|quin)/i.test(text.trim());
}

// Build the prompt sent to the intelligence layer.
// The Today passage is the PRIMARY interpretive anchor — the response
// must center it, not substitute another passage. The user's reflection
// is treated honestly as journal content, not a generic Ask question.
function buildReflectionPrompt(reflection: string, ctx: ReflectionContext, responseLanguage: 'en' | 'es'): string {
  const lang = responseLanguage;
  const passageHeader = lang === 'es'
    ? `Pasaje asignado de hoy: ${ctx.passageReference}`
    : `Today's assigned passage: ${ctx.passageReference}`;
  const anchor = lang === 'es'
    ? `Estás respondiendo dentro del Walk de Today, no en Ask general. El pasaje asignado de hoy es ${ctx.passageReference}. Tu respuesta DEBE interpretar y aplicar ese pasaje primero y tratarlo como el contexto bíblico principal. No sustituyas otro pasaje como respuesta principal. Puedes mencionar pasajes complementarios brevemente, pero ${ctx.passageReference} debe ser el centro de tu respuesta. No comiences buscando escritura no relacionada.`
    : `You are responding inside Today's Walk, not general Ask. The assigned Today passage is ${ctx.passageReference}. Your response MUST interpret and apply that passage first and treat it as the primary biblical context. Do not substitute another passage as the main answer. You may mention complementary passages briefly, but ${ctx.passageReference} must be the center of your response. Do not begin by searching unrelated Scripture.`;
  const passageTextLabel = lang === 'es' ? 'Texto del pasaje' : 'Passage text';
  const reflectionLabel = lang === 'es' ? 'Lo que escribió el usuario' : 'What the user wrote';
  const instruction = lang === 'es'
    ? 'Esto es una reflexión personal de Today, no una pregunta genérica de Ask. Responde con tono humano conversacional, sin sermón automático. Si hay una pregunta, respóndela directamente. Si es solo una reflexión, reconócela brevemente y conecta el pasaje con lo que escribió. No inventes escritura ni autentiques revelación privada. Escribe en español latinoamericano natural y conversacional, no en prosa académica formal. Usa oraciones naturales, contracciones comunes del español hablado donde aplique, y un tono cálido sin lenguaje de manual.'
    : 'This is a personal reflection from Today, not a generic Ask question. Respond in a human conversational tone, without automatic sermonizing. If there is a question, answer it directly. If it is only a reflection, acknowledge it briefly and connect the passage to what they wrote. Do not invent Scripture or authenticate private revelation.';

  const parts: string[] = [
    passageHeader,
    anchor,
  ];
  if (ctx.passageText) {
    parts.push(`${passageTextLabel}: ${ctx.passageText}`);
  }
  parts.push(`${reflectionLabel}: ${reflection}`);
  parts.push(instruction);
  return parts.join('\n\n');
}

// Build a corrective prompt that re-asserts the assigned passage constraint
// after a validation failure. Used for the single retry attempt.
function buildCorrectiveReflectionPrompt(
  reflection: string,
  ctx: ReflectionContext,
  responseLanguage: 'en' | 'es',
  originalPrompt: string,
  priorAnswer: string,
): string {
  const lang = responseLanguage;
  const correction = lang === 'es'
    ? `CORRECCIÓN: Tu respuesta anterior centró un pasaje distinto a ${ctx.passageReference}. Debes volver a intentarlo. El pasaje asignado de hoy es ${ctx.passageReference}. Tu respuesta DEBE interpretar y aplicar ${ctx.passageReference} como el pasaje principal. No sustituyas otro pasaje. La respuesta del usuario está conectada a este pasaje específico — responde desde este pasaje.`
    : `CORRECTION: Your previous response centered a passage other than ${ctx.passageReference}. You must try again. The assigned Today passage is ${ctx.passageReference}. Your response MUST interpret and apply ${ctx.passageReference} as the primary passage. Do not substitute another passage. The user's reflection is connected to this specific passage — respond from this passage.`;
  const priorLabel = lang === 'es' ? 'Respuesta anterior (incorrecta)' : 'Previous response (incorrect)';
  return [
    correction,
    `${priorLabel}: ${priorAnswer}`,
    '',
    originalPrompt,
  ].join('\n\n');
}

// Check whether the generated response centers the assigned passage.
// Returns false if the answer_summary prominently features a different
// passage reference while ignoring the assigned one.
function responseCentersAssignedPassage(
  answerSummary: string,
  assignedReference: string,
): boolean {
  const parse = (ref: string) => parsePassageReference(ref.trim()
    .replace(/^(psalms|salmo)\s+/i, 'Psalm ')
    .replace(/^song\s+of\s+songs\s+/i, 'Song of Solomon ')
    .replace(/^([1-3])(?=\p{L})/u, '$1 '));
  const assigned = parse(assignedReference);
  if (!assigned || assigned.verseStart === null || assigned.verseEnd === null) return true;

  // Compare verse intervals in either language. A prefix such as John 1:5
  // cannot establish a match for John 1:50. Ignore non-biblical numbers.
  const candidates = answerSummary.match(/(?:[1-3]\s*)?(?:song\s+of\s+(?:songs|solomon)|\p{L}+)\s+\d+:\d+(?:[-–—]\d+)?/giu) ?? [];
  let cited = false;
  for (const text of candidates) {
    const ref = parse(text);
    if (!ref || ref.verseStart === null || ref.verseEnd === null) continue;
    cited = true;
    if (assigned.book === ref.book && assigned.chapter === ref.chapter &&
        assigned.verseStart <= ref.verseEnd && ref.verseStart <= assigned.verseEnd) return true;
  }
  return !cited;
}

export async function generateReflectionResponse(
  args: GenerateReflectionResponseArgs,
): Promise<GenerateReflectionResponseResult> {
  const { reflection, context, profile, theologicalDepth, responseLanguage, turnLogin, stillCurrent } = args;
  const changed = () => new Error(responseLanguage === 'es'
    ? 'La sesión o la reflexión cambió. Vuelve a intentarlo.'
    : 'Your session or reflection changed. Please try again.');
  const current = stillCurrent ?? (() => true);
  if (!current() || (profile && (!turnLogin || !stillCurrent))) throw changed();
  const responseLanguageName = responseLanguage === 'es' ? 'Spanish' : 'English';
  const reflectionPrompt = buildReflectionPrompt(reflection, context, responseLanguage);


  let response = await fetchIntelligenceResponse(
    reflectionPrompt,
    profile,
    theologicalDepth,
    [],
    `today-reflection-${context.passageReference}`,
    responseLanguageName,
    undefined, undefined, turnLogin, current,
  );
  if (!current()) throw changed();

  // Combined validation: both passage grounding AND language must pass.
  // A response is not accepted if only one passes.
  const passageOk = responseCentersAssignedPassage(response.answer_summary, context.passageReference);
  const spanishNeeded = responseLanguage === 'es';
  const spanishOk = !spanishNeeded || isPredominantlySpanish(response.answer_summary);

  // Preserve human support without turning it into another study request.
  if (response.human_support_recommended || (passageOk && spanishOk)) {
    return { response, reflectionPrompt };
  }

  const mismatch = spanishNeeded
    ? 'No pudimos verificar la respuesta en español para el pasaje de hoy. Tu reflexión sigue guardada.'
    : 'We couldn’t verify the answer for today’s passage. Your reflection is still saved.';
  // Older servers do not establish whether a second request is unmetered.
  if (response.automatic_reflection_retry_allowed !== true) {
    throw new Error(mismatch + (spanishNeeded
      ? ' Si vuelves a intentarlo, podrías usar otra consulta diaria.'
      : ' Trying again may use another daily Ask request.'));
  }

  // Build a corrective prompt that addresses whichever validation failed.
  // A single retry — no infinite loop.
  let correctivePrompt: string;
  if (!passageOk && !spanishOk) {
    // Both failed: use passage correction (which also re-asserts Spanish via
    // the original prompt's Spanish instruction)
    correctivePrompt = buildCorrectiveReflectionPrompt(
      reflection, context, responseLanguage, reflectionPrompt, response.answer_summary,
    );
  } else if (!passageOk) {
    correctivePrompt = buildCorrectiveReflectionPrompt(
      reflection, context, responseLanguage, reflectionPrompt, response.answer_summary,
    );
  } else {
    // Only Spanish failed
    correctivePrompt = buildSpanishCorrectionPrompt(
      reflection, context, reflectionPrompt, response.answer_summary,
    );
  }

  response = await fetchIntelligenceResponse(
    correctivePrompt,
    profile,
    theologicalDepth,
    [],
    `today-reflection-${context.passageReference}`,
    responseLanguageName,
    undefined, undefined, turnLogin, current,
  );
  if (!current()) throw changed();

  if (!response.human_support_recommended &&
      (!responseCentersAssignedPassage(response.answer_summary, context.passageReference) ||
       (spanishNeeded && !isPredominantlySpanish(response.answer_summary)))) {
    throw new Error(mismatch);
  }
  return { response, reflectionPrompt };
}

// Attach an AI answer only to the exact already-saved reflection. Never
// recreate a deleted row or replace another edit. The server still enforces RLS.
export async function saveReflectionAndResponse(
  saved: WalkReflection,
  owner: string,
  result: GenerateReflectionResponseResult,
  context: ReflectionContext,
  responseLanguage: 'en' | 'es',
  turnLogin: ReturnType<typeof trackLogin>,
  stillCurrent: () => boolean,
): Promise<WalkReflection> {
  const changed = () => new Error(responseLanguage === 'es'
    ? 'No se pudo confirmar la reflexión guardada. Revisa Membresía antes de volver a intentarlo.'
    : 'Could not confirm the saved reflection. Check Membership before trying again.');
  if (!owner || saved.user_id !== owner || !saved.id || !saved.walk_id ||
      !stillCurrent()) throw changed();
  await confirmAskLogin(owner, turnLogin);
  if (!stillCurrent()) throw changed();
  const aiResponse: WalkReflectionAIResponse = {
    answer_summary: result.response.answer_summary,
    passage_reference: context.passageReference,
    reflection_prompt: result.reflectionPrompt,
    response_language: responseLanguage,
    generated_at: new Date().toISOString(),
    structured: result.response,
  };

  // An interrupted transport may still have committed. Bound the local
  // wait, fail closed, and never automatically send another update.
  const controller = new AbortController();
  const deadline = Date.now() + 12_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const expires = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(changed()); }, 12_000);
    });
    const { data: updated, error } = await Promise.race([
      supabase.from('walk_reflections')
        .update({ ai_response: aiResponse as unknown as Record<string, unknown> })
        .eq('user_id', owner)
        .eq('walk_id', saved.walk_id)
        .eq('id', saved.id)
        .eq('body', saved.body)
        .select('*')
        .abortSignal(controller.signal)
        .maybeSingle(),
      expires,
    ]);
    if (Date.now() >= deadline || !stillCurrent()) throw changed();
    await confirmAskLogin(owner, turnLogin);
    if (Date.now() >= deadline || !stillCurrent() || error || updated?.id !== saved.id ||
        updated.user_id !== owner || updated.walk_id !== saved.walk_id ||
        updated.body !== saved.body ||
        updated.ai_response?.generated_at !== aiResponse.generated_at ||
        updated.ai_response?.passage_reference !== context.passageReference ||
        updated.ai_response?.response_language !== responseLanguage ||
        updated.ai_response?.answer_summary !== aiResponse.answer_summary) throw changed();
    return updated as WalkReflection;
  } catch {
    throw changed();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

// Store a new authored reflection or fill an empty existing record. An
// unavailable read is not an empty row. Never overwrite an existing author.
export async function saveUserReflection(
  walkId: string, reflection: string, guard: TodayOwnership,
): Promise<WalkReflection | null> {
  const body = reflection.trim();
  const owner = guard.owner;
  if (!walkId || !owner || !isSubstantiveReflection(body)) throw new Error('reflection_unconfirmed');
  const { data: existing, error } = await guard.run(signal => supabase
    .from('walk_reflections').select('*').eq('user_id', owner).eq('walk_id', walkId)
    .order('created_at', { ascending: false }).limit(1).abortSignal(signal).maybeSingle());
  if (error || (existing && (!existing.id || existing.user_id !== owner || existing.walk_id !== walkId ||
      typeof existing.body !== 'string'))) throw new Error('reflection_unconfirmed');
  if (existing && (existing.body.trim() || existing.ai_response !== null)) return null;
  const { data, error: writeError } = await guard.run(signal => existing
    ? supabase.from('walk_reflections').update({ body }).eq('id', existing.id)
        .eq('user_id', owner).eq('walk_id', walkId).eq('body', existing.body)
        .is('ai_response', null).select('*').abortSignal(signal).maybeSingle()
    : supabase.from('walk_reflections').insert({ user_id: owner, walk_id: walkId, body, input_mode: 'text' })
        .select('*').abortSignal(signal).maybeSingle());
  if (writeError || !data?.id || (existing && data.id !== existing.id) || data.user_id !== owner ||
      data.walk_id !== walkId || data.body !== body || data.ai_response !== null)
    throw new Error('reflection_unconfirmed');
  return data as WalkReflection;
}

// Compare against the exact original body the user opened for editing, not a
// fresh body silently read just before writing. A concurrent edit or deletion
// must fail instead of falling back to an insert or overwriting the new version.
export async function updateUserReflectionById(
  original: WalkReflection, newBody: string, guard: TodayOwnership,
): Promise<WalkReflection> {
  const body = newBody.trim();
  const owner = guard.owner;
  if (!original.id || !original.walk_id || !owner || original.user_id !== owner ||
      !isSubstantiveReflection(body)) throw new Error('reflection_unconfirmed');
  const changed = original.body !== body;
  if (!changed) {
    const { data, error } = await guard.run(signal => supabase.from('walk_reflections')
      .select('*').eq('id', original.id).eq('user_id', owner).eq('walk_id', original.walk_id)
      .eq('body', original.body).abortSignal(signal).maybeSingle());
    if (error || data?.id !== original.id || data.user_id !== owner ||
        data.walk_id !== original.walk_id || data.body !== body) throw new Error('reflection_unconfirmed');
    return data as WalkReflection;
  }
  const { data, error } = await guard.run(signal => supabase.from('walk_reflections')
    .update({ body, ai_response: null }).eq('id', original.id).eq('user_id', owner)
    .eq('walk_id', original.walk_id).eq('body', original.body)
    .select('*').abortSignal(signal).maybeSingle());
  if (error || data?.id !== original.id || data.user_id !== owner ||
      data.walk_id !== original.walk_id || data.body !== body || data.ai_response !== null)
    throw new Error('reflection_unconfirmed');
  return data as WalkReflection;
}

// An unavailable lock check is never permission to replace a passage. Even
// a placeholder reflection row is conservatively protected.
// The client-side read and subsequent walk write are not one DB transaction.
export async function isWalkPassageLocked(walkId: string, guard: TodayOwnership): Promise<boolean> {
  const { data, error } = await guard.run(signal => supabase.from('walk_reflections')
    .select('id,user_id,walk_id').eq('user_id', guard.owner).eq('walk_id', walkId)
    .limit(1).abortSignal(signal));
  if (error || !Array.isArray(data) ||
      data.some(row => row.user_id !== guard.owner || row.walk_id !== walkId))
    throw new Error('reflection_unconfirmed');
  return data.length > 0;
}

// Validate that an answer_summary is predominantly Spanish.
// Uses common Spanish function words and sentence markers. Does NOT reject
// Bible book names, proper nouns, or short English source titles.
function isPredominantlySpanish(text: string): boolean {
  const lower = text.toLowerCase();
  const spanishMarkers = [
    ' que ', ' de ', ' en ', ' es ', ' por ', ' con ', ' para ', ' una ', ' un ',
    ' el ', ' la ', ' los ', ' las ', ' se ', ' no ', ' sí ', ' cuando ',
    ' porque ', ' como ', ' pero ', ' también ', ' esto ', ' esta ', ' estos ',
    ' estas ', ' todo ', ' toda ', ' todos ', ' todas ', ' puedes ', ' puede ',
    ' somos ', ' estamos ', ' estoy ', ' está ', ' están ', ' ha ', ' han ',
    ' su ', ' sus ', ' nuestro ', ' nuestra ', ' nuestros ', ' nuestras ',
    ' más ', ' muy ', ' entonces ', ' así ', ' cada ', ' sobre ', ' entre ',
    ' desde ', ' hasta ', ' sin ', ' incluso ', ' siempre ', ' nunca ',
    ' respuesta ', ' pasaje ', ' escritura ', ' dios ', ' señor ', ' jesús ',
    ' cristo ', ' fe ', ' vida ', ' hoy ', ' palabra ',
  ];
  let spanishCount = 0;
  for (const marker of spanishMarkers) {
    if (lower.includes(marker)) spanishCount++;
  }
  // Common English function words that would indicate English prose
  const englishMarkers = [
    ' the ', ' you ', ' is ', ' are ', ' and ', ' but ', ' with ', ' for ',
    ' that ', ' this ', ' have ', ' has ', ' will ', ' can ', ' not ',
    ' your ', ' our ', ' their ', ' what ', ' when ', ' because ',
  ];
  let englishCount = 0;
  for (const marker of englishMarkers) {
    if (lower.includes(marker)) englishCount++;
  }
  // Substantive Spanish prose should trigger several markers
  return spanishCount >= 4 && spanishCount > englishCount;
}

// Build a corrective prompt for Spanish language retry.
// Preserves the assigned passage constraint.
function buildSpanishCorrectionPrompt(
  reflection: string,
  ctx: ReflectionContext,
  originalPrompt: string,
  priorAnswer: string,
): string {
  const correction = `CORRECCIÓN DE IDIOMA: Tu respuesta anterior no estaba en español. Reescribe la respuesta completa en español latinoamericano natural. No traduzcas mecánicamente del inglés. Preserva el pasaje asignado: ${ctx.passageReference}. Mantén las citas bíblicas en RV1909. Devuelve la respuesta completa en español.`;
  return [
    correction,
    `Respuesta anterior (idioma incorrecto): ${priorAnswer}`,
    '',
    originalPrompt,
  ].join('\n\n');
}

// Load the most recent walk_reflection for a given walk (with AI response if present).
export async function loadWalkReflection(walkId: string, owner: string): Promise<WalkReflection | null> {
  const { data, error } = await supabase
    .from('walk_reflections')
    .select('*')
    .eq('user_id', owner)
    .eq('walk_id', walkId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || (data && (data.user_id !== owner || data.walk_id !== walkId))) throw new Error('reflection_unavailable');
  return data as WalkReflection | null;
}
