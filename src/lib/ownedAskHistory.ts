import { trackLogin } from './sameLogin';
import { supabase } from '@/lib/supabase';
import type { AskIntent } from '@/lib/types';
import type { StructuredTheologicalResponse } from '@/lib/intelligenceTypes';

type Language = 'en' | 'es';
type Turn = { role: 'user'; body: string } | {
  role: 'assistant'; body: string; response_language: Language;
  structured_payload: StructuredTheologicalResponse;
};

// Bound each operation locally as well as forwarding cancellation to the
// transport. A late save may have committed. Never retry a write automatically.
const waitMs = 12_000;
class HistoryTimeout extends Error {}
async function bounded<T>(task: PromiseLike<T>, message = 'history_unavailable'): Promise<T> {
  const until = Date.now() + waitMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([task, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HistoryTimeout(message)), waitMs);
    })]);
    if (Date.now() >= until) throw new HistoryTimeout(message);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

type CheckLogin = ReturnType<typeof trackLogin>;
async function session(owner: string, check?: CheckLogin): Promise<CheckLogin> {
  const { data, error } = await bounded(supabase.auth.getSession(), 'account_changed');
  const current = data.session;
  if (!owner || error || !current?.access_token || current.user.id !== owner ||
      (check && !check(current))) throw Error('account_changed');
  return check ?? trackLogin(current);
}
// Keep one login across consent, the question write, generation and the reply.
export function confirmAskLogin(owner: string, original?: CheckLogin) {
  return session(owner, original);
}
const timeout = () => AbortSignal.timeout(waitMs);

export async function recentConversations(owner: string) {
  const check = await session(owner);
  const { data, error } = await bounded(supabase.from('ask_conversations')
    .select('id,user_id,title,updated_at,language,archived_at')
    .eq('user_id', owner).is('archived_at', null)
    .order('updated_at', { ascending: false }).order('id', { ascending: false })
    .limit(30).abortSignal(timeout()));
  await session(owner, check);
  if (error || !Array.isArray(data) || data.some(row => !row.id || row.user_id !== owner || row.archived_at !== null)) {
    throw Error('history_unavailable');
  }
  return data;
}

// Stored JSON can predate the current answer schema. Protect the reading
// controls and follow-up context without rewriting an old record or claiming
// that its sources have been re-verified. Fall back to the saved body if a
// structured field required for those controls is unusable.
type StoredRow = Record<string, unknown>;
const isRow = (value: unknown): value is StoredRow =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const optionalText = (value: unknown) => value == null || typeof value === 'string';
const textFields = (row: StoredRow, fields: string[]) =>
  fields.every(key => optionalText(row[key]));
const optionalRows = (value: unknown, valid: (row: StoredRow) => boolean) =>
  value == null || (Array.isArray(value) && value.every(item => isRow(item) && valid(item)));
const safeSource = (row: StoredRow) => {
  if (typeof row.source_type !== 'string' || !row.source_type ||
      Object.prototype.hasOwnProperty.call(Object.prototype, row.source_type) ||
      !textFields(row, ['source_id','author','work','section','citation','url']) ||
      typeof row.verified !== 'boolean') return false;
  if (row.url) {
    try { if (!['https:', 'http:'].includes(new URL(row.url as string).protocol)) return false; }
    catch { return false; }
  }
  return true;
};
const scripturePointer = (row: StoredRow) =>
  typeof row.canonical_book === 'string' && !!row.canonical_book &&
  ['chapter','verse_start','verse_end'].every(key => Number.isSafeInteger(row[key]) && Number(row[key]) > 0) &&
  Number(row.verse_end) >= Number(row.verse_start) && (row.role === 'primary' || row.role === 'supporting');

export function isRestorableAskPayload(value: unknown): boolean {
  if (!isRow(value) || typeof value.answer_summary !== 'string' ||
      !Array.isArray(value.validation_warnings) || !value.validation_warnings.every(w => typeof w === 'string') ||
      !Array.isArray(value.recommended_scripture) || !value.recommended_scripture.every(row =>
        isRow(row) && typeof row.reference === 'string' && textFields(row, ['reading_objective','reason'])) ||
      !Array.isArray(value.biblical_basis) || !value.biblical_basis.every(row =>
        isRow(row) && typeof row.reference === 'string' && textFields(row, ['relevance','contextual_note']))) return false;

  if (!textFields(value, ['scripture_context','reformed_understanding','other_christian_views','application',
    'prayer_guidance','divine_revelation_response','teacher_attribution_blocked','human_support_note','query_id','provider']) ||
      !['confessional_sources','historical_sources','modern_sources','scripture_sources'].every(key =>
        optionalRows(value[key], safeSource)) ||
      !optionalRows(value.personal_context_items, row => typeof row.source_type === 'string' &&
        typeof row.factual_summary === 'string' && textFields(row, ['scripture_reference','topic'])) ||
      !optionalRows(value.memory_proposals, row => typeof row.content === 'string' &&
        typeof row.type === 'string' && ['PROFILE','PREFERENCE','CURRENT_SEASON','SPIRITUAL_GOAL','BIBLE_STUDY',
          'PRAYER_CONTEXT','LIFE_EVENT','RELATIONSHIP_CONTEXT','TEMPORARY_CONTEXT','REFLECTION_PATTERN'].includes(row.type) &&
        typeof row.sensitivity === 'string' && ['normal','personal','highly_sensitive'].includes(row.sensitivity) &&
        (row.requires_explicit_opt_in == null || typeof row.requires_explicit_opt_in === 'boolean') &&
        textFields(row, ['reason'])) ||
      !optionalRows(value.inline_references, row => scripturePointer(row) && typeof row.display_text === 'string')) return false;
  const flow = value.scripture_testing_flow;
  if (flow != null && (!isRow(flow) || !textFields(flow, ['what_scripture_clearly_teaches',
    'what_scripture_does_not_say','wisdom_considerations','human_counsel','prayer']))) return false;
  const context = value.last_assistant_context;
  return context == null || (isRow(context) && typeof context.topic === 'string' &&
    Array.isArray(context.scripture_references) && context.scripture_references.every(row =>
      isRow(row) && scripturePointer(row)));
}

export async function readConversation(owner: string, id: string) {
  return readForLogin(owner, id, await session(owner));
}

async function readForLogin(owner: string, id: string, check: CheckLogin) {
  const confirmVisible = async () => {
    const { data: parent, error: denied } = await bounded(supabase.from('ask_conversations')
      .select('id,user_id,archived_at').eq('id', id).eq('user_id', owner)
      .is('archived_at', null).abortSignal(timeout()).maybeSingle());
    await session(owner, check);
    if (denied || parent?.id !== id || parent.user_id !== owner || parent.archived_at !== null) {
      throw Error('history_unavailable');
    }
  };
  await confirmVisible();
  const rows: Array<{ id: string; role: 'user' | 'assistant'; body: string; structured_payload: unknown; response_language: string | null }> = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const offset = rows.length;
    const { data, count, error } = await bounded(supabase.from('ask_messages')
      .select('id,user_id,conversation_id,role,body,structured_payload,response_language', { count: 'exact' })
      .eq('conversation_id', id).eq('user_id', owner)
      .order('created_at', { ascending: true }).order('id', { ascending: true })
      .range(offset, offset + 99).abortSignal(timeout()));
    await session(owner, check);
    if (error || !Array.isArray(data) || !data.length || count == null || !Number.isSafeInteger(count) ||
        (total !== undefined && count !== total) || offset + data.length > count) {
      throw Error('history_unavailable');
    }
    total = count;
    for (const row of data) {
      if (!row.id || seen.has(row.id) || row.user_id !== owner || row.conversation_id !== id ||
          !['user','assistant'].includes(row.role) || typeof row.body !== 'string') throw Error('history_unavailable');
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < total);
  // A concurrent archive or deletion can occur between page reads.
  await confirmVisible();
  return rows;
}

// One server transaction owns both inserts. Never fall back to two independent
// writes or replay a mutation after an ambiguous transport failure.
export async function startAskChat(owner: string, question: string, intent: AskIntent, language: Language, original?: CheckLogin, current?: () => boolean) {
  const check = await session(owner, original);
  if (current && !current()) throw Error('turn_cancelled');
  const id = crypto.randomUUID();
  let uncertain = false;
  let confirmed = false;
  const until = Date.now() + waitMs;
  const signal = timeout();
  try {
    const { data, error, status } = await bounded(supabase.rpc('start_ask_chat_v1', {
      p_account: owner, p_chat: id, p_question: question, p_intent: intent, p_language: language,
    }).abortSignal(signal), 'conversation_unconfirmed');
    if (signal.aborted || Date.now() >= until) throw new HistoryTimeout('conversation_unconfirmed');
    confirmed = !error && data?.chat === id && data.account === owner && typeof data.message === 'string' && !!data.message;
    uncertain = status === 0 || status === 408 || status >= 500;
  } catch (error) {
    if (signal.aborted || Date.now() >= until || error instanceof HistoryTimeout) {
      throw new HistoryTimeout('conversation_unconfirmed');
    }
    uncertain = true;
  }
  await session(owner, check);
  if (confirmed) return id;
  if (uncertain) {
    // Check only the exact fresh ID on this account. A recovered question
    // has not been sent to the AI yet. A second turn makes this ambiguous.
    try {
      const rows = await readForLogin(owner, id, check);
      if (rows.length === 1 && rows[0].role === 'user' && rows[0].body === question) return id;
    } catch {
      await session(owner, check);
    }
  }
  throw Error('conversation_unconfirmed');
}

export async function saveTurn(owner: string, id: string, turn: Turn, original?: CheckLogin, current?: () => boolean) {
  const check = await session(owner, original);
  if (current && !current()) throw Error('turn_cancelled');
  const { data, error } = await bounded(supabase.from('ask_messages')
    .insert({ ...turn, user_id: owner, conversation_id: id })
    .select('id,user_id,conversation_id,role').abortSignal(timeout()).single(), 'message_unconfirmed');
  await session(owner, check);
  if (error || !data?.id || data.user_id !== owner || data.conversation_id !== id || data.role !== turn.role) {
    throw Error('message_unconfirmed');
  }
}

export async function changeConversation(owner: string, id: string, action: 'archive' | 'delete') {
  const check = await session(owner);
  // The parent FK cascades to its messages in this same transaction.
  // A separate message delete could erase history even when the parent write fails.
  const table = supabase.from('ask_conversations');
  const query = action === 'delete' ? table.delete() : table.update({ archived_at: new Date().toISOString() });
  const { data, error } = await bounded(query.eq('id', id).eq('user_id', owner).is('archived_at', null)
    .select('id,user_id,archived_at').abortSignal(timeout()).single(), 'change_unconfirmed');
  await session(owner, check);
  if (error || !data || data.id !== id || data.user_id !== owner ||
      (action === 'archive' && !data.archived_at)) throw Error('change_unconfirmed');
}
