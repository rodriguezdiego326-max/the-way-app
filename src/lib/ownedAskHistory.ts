import { supabase } from '@/lib/supabase';
import type { AskIntent } from '@/lib/types';
import type { StructuredTheologicalResponse } from '@/lib/intelligenceTypes';

type Language = 'en' | 'es';
type Turn = { role: 'user'; body: string } | {
  role: 'assistant'; body: string; response_language: Language;
  structured_payload: StructuredTheologicalResponse;
};

// The client session can change while a database request is in flight.
// The owner predicates and row policies bind the request, and the final
// session check prevents a stale response appearing on another account.
async function session(owner: string) {
  const { data, error } = await supabase.auth.getSession();
  if (!owner || error || data.session?.user.id !== owner) throw Error('account_changed');
}
const timeout = () => AbortSignal.timeout(12000);

export async function recentConversations(owner: string) {
  await session(owner);
  const { data, error } = await supabase.from('ask_conversations')
    .select('id,user_id,title,updated_at,language,archived_at')
    .eq('user_id', owner).is('archived_at', null)
    .order('updated_at', { ascending: false }).order('id', { ascending: false })
    .limit(30).abortSignal(timeout());
  await session(owner);
  if (error || !Array.isArray(data) || data.some(row => !row.id || row.user_id !== owner || row.archived_at !== null)) {
    throw Error('history_unavailable');
  }
  return data;
}

export async function readConversation(owner: string, id: string) {
  await session(owner);
  const { data: parent, error: denied } = await supabase.from('ask_conversations')
    .select('id,user_id,archived_at').eq('id', id).eq('user_id', owner)
    .is('archived_at', null).abortSignal(timeout()).maybeSingle();
  await session(owner);
  if (denied || parent?.id !== id || parent.user_id !== owner || parent.archived_at !== null) {
    throw Error('history_unavailable');
  }
  const rows: Array<{ id: string; role: 'user' | 'assistant'; body: string; structured_payload: unknown; response_language: string | null }> = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const offset = rows.length;
    const { data, count, error } = await supabase.from('ask_messages')
      .select('id,user_id,conversation_id,role,body,structured_payload,response_language', { count: 'exact' })
      .eq('conversation_id', id).eq('user_id', owner)
      .order('created_at', { ascending: true }).order('id', { ascending: true })
      .range(offset, offset + 99).abortSignal(timeout());
    await session(owner);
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
  return rows;
}

export async function openConversation(owner: string, title: string, intent: AskIntent, language: Language) {
  await session(owner);
  const { data, error } = await supabase.from('ask_conversations')
    .insert({ user_id: owner, title, intent, language })
    .select('id,user_id').abortSignal(timeout()).single();
  await session(owner);
  if (error || !data?.id || data.user_id !== owner) throw Error('conversation_unconfirmed');
  return data.id as string;
}

export async function saveTurn(owner: string, id: string, turn: Turn) {
  await session(owner);
  const { data, error } = await supabase.from('ask_messages')
    .insert({ ...turn, user_id: owner, conversation_id: id })
    .select('id,user_id,conversation_id,role').abortSignal(timeout()).single();
  await session(owner);
  if (error || !data?.id || data.user_id !== owner || data.conversation_id !== id || data.role !== turn.role) {
    throw Error('message_unconfirmed');
  }
}

export async function changeConversation(owner: string, id: string, action: 'archive' | 'delete') {
  await session(owner);
  // The parent FK cascades to its messages in this same transaction.
  // A separate message delete could erase history even when the parent write fails.
  const table = supabase.from('ask_conversations');
  const query = action === 'delete' ? table.delete() : table.update({ archived_at: new Date().toISOString() });
  const { data, error } = await query.eq('id', id).eq('user_id', owner).is('archived_at', null)
    .select('id,user_id,archived_at').abortSignal(timeout()).single();
  await session(owner);
  if (error || !data || data.id !== id || data.user_id !== owner ||
      (action === 'archive' && !data.archived_at)) throw Error('change_unconfirmed');
}
