import { trackLogin } from './sameLogin';
import { matchesPrayerTopic } from '../../supabase/functions/memory-retrieval/prayerTopic';
import { recentTurns, versePointer } from '../../supabase/functions/the-way-intelligence/askContext';
import { supabase } from './supabase';
import type {
  IntelligenceRequest,
  StructuredTheologicalResponse,
  MemoryEvidence,
} from './intelligenceTypes';

import type { Profile, Memory } from './types';

// ============================================================
// SOLAPATH Intelligence — Client Service
// Calls the server-side edge function, handles development fallback,
// and manages selective memory retrieval.
// ============================================================

export async function fetchIntelligenceResponse(
  question: string,
  profile: Profile | null,
  theologicalDepth: string,
  conversationHistory: Array<{ role: 'user' | 'assistant'; body: string }>,
  sessionId?: string,
  responseLanguage?: string,
  lastAssistantContext?: IntelligenceRequest['last_assistant_context'],
  currentChatId?: string,
  turnLogin?: ReturnType<typeof trackLogin>,
  // Only guard dispatch. A sent answer can still be saved to its original chat.
  stillPreparing: () => boolean = () => true,
): Promise<StructuredTheologicalResponse> {
  const es = responseLanguage === 'Spanish' || responseLanguage === 'es';
  const changed = es
    ? 'La sesión cambió. Comprueba tu cuenta y vuelve a intentarlo.'
    : 'Your session changed. Check your account and try again.';
  const sessionForQuestion = async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token ||
      (profile && (!profile.id || data.session.user?.id !== profile.id))) throw new Error(changed);
    return data.session;
  };
  // The answer deadline only begins after dispatch. Bound preparation
  // separately so a stalled lookup cannot silently send a question later.
  const notSent = es
    ? 'No se envió la pregunta para generar una respuesta. Revisa tu conexión y vuelve a intentarlo.'
    : 'Your question was not sent for an answer. Check your connection and try again.';
  // A suspended WebView may resume promise callbacks before queued timers.
  // Check elapsed time at each boundary as well as scheduling the timer.
  const prepareBy = Date.now() + 15_000;
  const prepare = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { active = false; reject(new Error(notSent)); }, 15_000);
    });
    const wait = async <T>(work: Promise<T>): Promise<T> => {
      const result = await Promise.race([work, deadline]);
      if (!active || !stillPreparing() || Date.now() >= prepareBy) throw new Error(notSent);
      return result;
    };
    try {
      const original = await wait(sessionForQuestion());
      if (turnLogin && !turnLogin(original)) throw new Error(changed);
      const sameLogin = trackLogin(original);
      const checkMemoryLogin = async () => {
        if (!active) throw new Error(notSent);
        const login = await wait(sessionForQuestion());
        if (!active || !sameLogin(login)) throw new Error(changed);
        return login.access_token;
      };
      const memoryOn = profile ? await wait(isMemoryEnabled(profile.id)) : false;

      const relevantMemories = memoryOn && profile ? await wait(retrieveRelevantMemories(question, profile.id)) : [];
      const memoryEvidence = memoryOn && profile ? await wait(
        retrieveMemoryEvidence(question, currentChatId, checkMemoryLogin, () => active && stillPreparing() && Date.now() < prepareBy),
      ) : [];

      const request: IntelligenceRequest = {
        question,
        theological_depth: theologicalDepth,
        response_language: responseLanguage,
        profile: profile && memoryOn
          ? {
              display_name: null,
              life_stage: profile.life_stage,
              season: profile.season,
              current_study: profile.current_study,
              theological_familiarity: profile.reformed_familiarity,
              bible_familiarity: profile.bible_familiarity,
              available_time_minutes: profile.available_time_minutes,
            }
          : undefined,
        relevant_memories: relevantMemories,
        memory_evidence: memoryEvidence.length > 0 ? memoryEvidence : undefined,
        conversation_history: recentTurns(conversationHistory, memoryOn),
        last_assistant_context: versePointer(lastAssistantContext),
        session_id: sessionId,
      };

      const current = await wait(sessionForQuestion());
      if (!sameLogin(current)) throw new Error(changed);
      return { current, request, sameLogin };
    } catch (error) {
      throw new Error(error instanceof Error && error.message === changed ? changed : notSent);
    } finally {
      active = false;
      clearTimeout(timer);
    }
  };
  const { current, request, sameLogin } = await prepare();
  if (!stillPreparing() || Date.now() >= prepareBy) throw new Error(notSent);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${current.access_token}`,
  };
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const interrupted = es
    ? 'No se pudo confirmar la respuesta. La consulta podría contar para tu límite diario. Revisa las consultas disponibles en Membresía antes de volver a enviarla.'
    : 'We couldn’t confirm the answer. This request may count toward your daily limit. Check your remaining requests in Membership before sending it again.';
  // A response can be lost after the server reserves a use. Bound both
  // headers and the body, even if a transport ignores cancellation.
  const controller = new AbortController();
  const sentDay = new Date().toISOString().slice(0, 10);
  const answerBy = Date.now() + 120_000;
  const checkAnswerTime = () => {
    if (controller.signal.aborted || Date.now() >= answerBy) {
      controller.abort();
      throw new Error(interrupted);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(interrupted));
      controller.abort();
    }, 120_000);
  });
  const readAnswer = async () => {
    const response = await fetch(`${supabaseUrl}/functions/v1/the-way-intelligence`, {
      method: 'POST',
      redirect: 'error',
      headers: { ...headers, 'apikey': supabaseAnonKey },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    checkAnswerTime();
    const data = await response.json().catch(() => null);
    checkAnswerTime();
    // Keep the final session read inside the same deadline. Never return a
    // late response (including plan details) to a replacement login.
    const finalSession = await sessionForQuestion().catch(() => null);
    return { response, data, originalLogin: !!finalSession && sameLogin(finalSession) };
  };
  const { response, data, originalLogin } = await Promise.race([readAnswer(), deadline])
    .catch(() => { throw new Error(interrupted); })
    .finally(() => clearTimeout(timer));

  checkAnswerTime();
  if (!originalLogin) {
    throw new Error(es
      ? 'La sesión cambió. La consulta podría contar para tu límite diario. Revisa Membresía antes de volver a enviarla.'
      : 'Your session changed. This request may count toward your daily limit. Check Membership before sending it again.');
  }
  if (!response.ok) {
    const status = response.status;
    const detail = data;
    const code = detail?.error;
    let errorMessage = interrupted;
    // A daily reservation and a short rate limit both use 429. Only the
    // explicit daily code can establish when the limit resets.
    if (status === 429 && code === 'limit_reached' && sentDay !== new Date().toISOString().slice(0, 10)) {
      // The service reply carries no usage day. Never assign a delayed denial
      // to the new day's allowance or automatically repeat the request.
      errorMessage = es
        ? 'El día cambió a las 00:00 UTC mientras esperabas. En Membresía, toca Actualizar detalles de los planes para ver cuántas consultas quedan hoy.'
        : 'The day changed at 00:00 UTC while you waited. In Membership, tap Refresh plan details to check how many requests you have left today.';
    } else if (status === 429 && code === 'limit_reached') {
      errorMessage = es
        ? 'Alcanzaste el límite diario de consultas. Se restablece a las 00:00 UTC.'
        : 'You’ve reached your daily limit for Ask SOLAPATH. It resets at 00:00 UTC.';
    } else if (status === 429) {
      errorMessage = es ? 'Espera un momento y vuelve a intentarlo.' : 'Too many requests. Please wait a moment and try again.';
    } else if (status === 403 && code === 'upgrade_required') {
      errorMessage = es
        ? 'El estudio profundo requiere otro plan. Elige otro nivel de estudio para continuar.'
        : 'Deep study requires a different plan. Choose another study level to continue.';
    } else if (status === 503 && (code === 'unavailable' || code === 'rate_check_unavailable')) {
      errorMessage = es
        ? 'No pudimos verificar tu acceso. Inténtalo de nuevo más tarde.'
        : 'We couldn’t verify your access. Please try again later.';
    } else if (status === 503 && code === 'ask_session_unavailable') {
      errorMessage = es
        ? 'No pudimos confirmar tu sesión. Revisa tu cuenta y las consultas disponibles antes de volver a enviar la pregunta.'
        : 'We couldn’t confirm your session. Check your account and remaining requests before sending the question again.';
    } else if ((status === 403 && code === 'ask_settings_changed') ||
               (status === 503 && code === 'ask_settings_unavailable')) {
      errorMessage = es
        ? 'Se detuvo la consulta. Revisa tu permiso para usar IA, la opción Memoria y las consultas disponibles antes de volver a enviarla.'
        : 'Your request stopped. Check your AI permission, Memory setting and remaining requests before sending again.';
    } else if (status === 403 && code === 'ai_consent_required') {
      errorMessage = es
        ? 'SOLAPATH necesita tu permiso para procesar la consulta con IA.'
        : 'SOLAPATH needs your permission to process this question with AI.';
    } else if (status === 401) {
      errorMessage = es ? 'Inicia sesión y vuelve a intentarlo.' : 'Please sign in and try again.';
    } else if (status === 503 && code === 'Consent check unavailable') {
      errorMessage = es ? 'No pudimos verificar tu permiso para usar IA. Inténtalo de nuevo.' : 'We couldn’t verify your AI permission. Please try again.';
    } else if (status === 403) {
      errorMessage = es ? 'No tienes acceso a esta función.' : 'You do not have access to this feature.';
    }
    throw new Error(errorMessage);
  }

  if (data?.validation_passed !== true || typeof data.answer_summary !== 'string' || !data.answer_summary.trim()) {
    throw new Error(interrupted);
  }
  // Discard legacy diagnostics before the UI saves the structured payload.
  delete data._provider_error;
  return data as StructuredTheologicalResponse;
}

// ============================================================
// Selective Memory Retrieval
// Only retrieves memories relevant to the current question.
// Does NOT dump the user's entire personal history.
// ============================================================

export async function isMemoryEnabled(profileId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('profiles')
    .select('memory_enabled')
    .eq('id', profileId)
    .maybeSingle();
  if (error) return false;
  return data?.memory_enabled === true;
}

async function retrieveRelevantMemories(
  question: string,
  ownerId: string,
): Promise<Array<{ category: string; content: string }>> {
  const { data: memories } = await supabase
    .from('memories')
    .select('category, content')
    .eq('user_id', ownerId)
    .eq('active', true)
    .order('created_at', { ascending: false })
    .limit(50);

  if (!memories || memories.length === 0) return [];

  const q = question.toLowerCase();
  const filtered: Array<{ category: string; content: string }> = [];

  for (const m of memories as Pick<Memory, 'category' | 'content'>[]) {
    const content = m.content.toLowerCase();
    const category = m.category.toLowerCase();

    // A generic request for prayer does not identify a saved prayer.
    if (category.includes('prayer') || category.includes('oración')) {
      if (matchesPrayerTopic(q, content)) filtered.push({ category: m.category, content: m.content });
      continue;
    }
    // Category-based relevance
    if (
      (q.includes('wife') || q.includes('marriage') || q.includes('husband')) &&
      (category.includes('family') || category.includes('relation') || content.includes('marriage'))
    ) {
      filtered.push({ category: m.category, content: m.content });
      continue;
    }
    if (
      (q.includes('work') || q.includes('job') || q.includes('business')) &&
      (category.includes('work') || content.includes('work') || content.includes('job'))
    ) {
      filtered.push({ category: m.category, content: m.content });
      continue;
    }
    if (
      (q.includes('patience') || q.includes('anger') || q.includes('stress')) &&
      (category.includes('growth') || content.includes('patience') || content.includes('anger'))
    ) {
      filtered.push({ category: m.category, content: m.content });
      continue;
    }
    if (
      (q.includes('child') || q.includes('parent') || q.includes('family')) &&
      (category.includes('family') || content.includes('child') || content.includes('parent'))
    ) {
      filtered.push({ category: m.category, content: m.content });
      continue;
    }

    // Keyword overlap for general questions
    const keywords = q.split(/\s+/).filter((w) => w.length > 4);
    if (keywords.some((k) => content.includes(k))) {
      filtered.push({ category: m.category, content: m.content });
    }
  }

  // Limit to most relevant
  return filtered.slice(0, 5);
}

// ============================================================
// Memory Proposal Handler
// ============================================================

export async function saveMemoryProposal(
  ownerId: string,
  content: string,
  type: string,
  sensitivity: 'normal' | 'personal' | 'highly_sensitive',
): Promise<void> {
  const categoryMap: Record<string, string> = {
    PROFILE: 'life_stage',
    PREFERENCE: 'preference',
    CURRENT_SEASON: 'life',
    SPIRITUAL_GOAL: 'goals',
    BIBLE_STUDY: 'bible_study',
    PRAYER_CONTEXT: 'prayer',
    LIFE_EVENT: 'life_event',
    RELATIONSHIP_CONTEXT: 'family',
    TEMPORARY_CONTEXT: 'life',
    REFLECTION_PATTERN: 'reflection',
  };

  // Map sensitivity levels to database values
  const sensitivityMap: Record<string, string> = {
    normal: 'low',
    personal: 'medium',
    highly_sensitive: 'high',
  };

  const clean = content.trim();
  if (!ownerId || !clean || clean.length > 4000) throw new Error('memory_invalid');
  const first = await supabase.auth.getSession();
  const original = first.data.session;
  if (first.error || !original?.access_token || original.user.id !== ownerId) throw new Error('account_changed');
  const sameLogin = trackLogin(original);
  const current = async () => {
    const session = await supabase.auth.getSession();
    if (session.error || !sameLogin(session.data.session)) throw new Error('account_changed');
  };
  const actor = await supabase.auth.getUser();
  if (actor.error || actor.data.user?.id !== ownerId) throw new Error('account_changed');
  const consent = await supabase.rpc('my_memory_retrieval_allowed_v1');
  if (consent.error || consent.data !== true) throw new Error('memory_unavailable');
  await current();
  const { data, error } = await supabase.from('memories').insert({
    user_id: ownerId,
    category: categoryMap[type] || 'life',
    content: clean,
    source: 'user_input',
    active: true,
    user_confirmed: true,
    sensitivity: sensitivityMap[sensitivity] || 'low',
  }).select('id,user_id,active,user_confirmed').maybeSingle();
  if (error || !data?.id || data.user_id !== ownerId || data.active !== true || data.user_confirmed !== true) throw new Error('memory_unconfirmed');
  await current();
}

// ============================================================
// Study Memory Evidence Retrieval
// Retrieves actual user-owned study records to ground
// "Remember when..." language. Only returns real evidence.
// ============================================================

async function retrieveMemoryEvidence(
  question: string,
  currentChatId: string | undefined,
  checkLogin: () => Promise<string>,
  maySend: () => boolean,
): Promise<MemoryEvidence[]> {
  const token = await checkLogin();
  if (!maySend()) throw Error('turn_cancelled');
  let data: { evidence?: MemoryEvidence[] };
  try {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

    const res = await fetch(`${supabaseUrl}/functions/v1/memory-retrieval`, {
      method: 'POST',
      redirect: 'error',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': supabaseAnonKey,
      },
      body: JSON.stringify({ question, conversation_id: currentChatId }),
    });

    if (!res.ok) return [];
    data = await res.json() as { evidence?: MemoryEvidence[] };
  } catch {
    return [];
  }
  // A replacement login must stop preparation even when memory is optional.
  await checkLogin();
  if (!Array.isArray(data?.evidence) || data.evidence.length > 8 || data.evidence.some(e =>
    !e || typeof e.source_id !== 'string' || !e.source_id || typeof e.source_type !== 'string' ||
    typeof e.factual_summary !== 'string' || typeof e.created_at !== 'string' ||
    !Number.isFinite(Date.parse(e.created_at)))) return [];
  // Only forward the fields produced by the seven reviewed Memory readers.
  // Nested values and transport diagnostics do not belong in an Ask request.
  const sources = ['bible_note', 'bible_reading', 'bookmark', 'highlight', 'today_walk', 'prayer', 'ask_conversation'];
  const selected: MemoryEvidence[] = [];
  for (const e of data.evidence) {
    if (!sources.includes(e.source_type) || (e.source_type === 'ask_conversation' && e.source_id === currentChatId)) continue;
    if (typeof e.relevance_reason !== 'string' ||
        (e.topic !== undefined && typeof e.topic !== 'string') ||
        (e.scripture_reference !== undefined && typeof e.scripture_reference !== 'string')) continue;
    const { source_type, source_id, created_at, factual_summary, relevance_reason, topic, scripture_reference } = e;
    selected.push({ source_type, source_id, created_at, factual_summary, relevance_reason,
      ...(topic !== undefined ? { topic } : {}),
      ...(scripture_reference !== undefined ? { scripture_reference } : {}) });
  }
  return selected;
}

