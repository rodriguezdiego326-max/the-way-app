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
  // Compare the login as well as the account. This is a local continuity
  // check only. Authentication and authorization stay on the service.
  const loginId = (token: string, user: string | undefined): string | null => {
    try {
      const parts = token.split('.');
      if (parts.length !== 3 || !user) return null;
      const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
      return claims?.sub === user && typeof claims.session_id === 'string' && claims.session_id.length > 0
        ? claims.session_id : null;
    } catch {
      return null;
    }
  };
  const original = await sessionForQuestion();
  const originalUser = original.user?.id;
  const originalToken = original.access_token;
  const sameLogin = (candidate: typeof original) => {
    if (candidate.user?.id !== originalUser) return false;
    if (candidate.access_token === originalToken) return true;
    const id = loginId(originalToken, originalUser);
    return id !== null && id === loginId(candidate.access_token, originalUser);
  };
  const memoryOn = profile ? await isMemoryEnabled(profile.id) : false;

  const relevantMemories = memoryOn && profile ? await retrieveRelevantMemories(question, profile.id) : [];
  const memoryEvidence = memoryOn && profile ? await retrieveMemoryEvidence(question, profile.id, currentChatId) : [];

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

  const current = await sessionForQuestion();
  if (!sameLogin(current)) throw new Error(changed);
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
    const data = await response.json().catch(() => null);
    // Keep the final session read inside the same deadline. Never return a
    // late response (including plan details) to a replacement login.
    const finalSession = await sessionForQuestion().catch(() => null);
    return { response, data, originalLogin: !!finalSession && sameLogin(finalSession) };
  };
  const { response, data, originalLogin } = await Promise.race([readAnswer(), deadline])
    .catch(() => { throw new Error(interrupted); })
    .finally(() => clearTimeout(timer));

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
    if (status === 429 && code === 'limit_reached') {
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

  await supabase.from('memories').insert({
    category: categoryMap[type] || 'life',
    content,
    source: 'user_input',
    active: true,
    user_confirmed: true,
    sensitivity: sensitivityMap[sensitivity] || 'low',
  });
}

// ============================================================
// Study Memory Evidence Retrieval
// Retrieves actual user-owned study records to ground
// "Remember when..." language. Only returns real evidence.
// ============================================================

async function retrieveMemoryEvidence(
  question: string,
  ownerId: string,
  currentChatId?: string,
): Promise<MemoryEvidence[]> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.access_token || sessionData.session.user?.id !== ownerId) return [];

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

    const res = await fetch(`${supabaseUrl}/functions/v1/memory-retrieval`, {
      method: 'POST',
      redirect: 'error',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${sessionData.session.access_token}`,
        'apikey': supabaseAnonKey,
      },
      body: JSON.stringify({ question, conversation_id: currentChatId }),
    });

    if (!res.ok) return [];
    const data = await res.json() as { evidence?: MemoryEvidence[] };
    if ((await supabase.auth.getSession()).data.session?.user?.id !== ownerId) return [];
    if (!Array.isArray(data.evidence) || data.evidence.length > 8 || data.evidence.some(e =>
      !e || typeof e.source_id !== 'string' || !e.source_id || typeof e.source_type !== 'string' ||
      typeof e.factual_summary !== 'string' || typeof e.created_at !== 'string' ||
      !Number.isFinite(Date.parse(e.created_at)))) return [];
    return data.evidence.filter(e => e.source_type !== 'ask_conversation' || e.source_id !== currentChatId);
  } catch {
    return [];
  }
}
