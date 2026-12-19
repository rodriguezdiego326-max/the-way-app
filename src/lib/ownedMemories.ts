import { supabase } from '@/lib/supabase';
import type { Memory } from '@/lib/types';

export const memoryPageSize = 50;
export type MemoryItem = Pick<Memory, 'id' | 'active' | 'category' | 'content' | 'source' | 'sensitivity' | 'user_confirmed' | 'created_at'>;

// Read one screen at a time. Distinguish a short server response from a
// genuine last page. The ID breaks ties for records imported together.
export async function readOwnedMemoryPage(owner: string, page: number, expected?: number) {
  const start = page * memoryPageSize;
  if (!owner || page < 0 || !Number.isSafeInteger(page) || !Number.isSafeInteger(start + memoryPageSize)) {
    throw Error('invalid_page');
  }
  const actor = await supabase.auth.getUser();
  if (actor.error || actor.data.user?.id !== owner) throw Error('account_changed');
  const { data, count, error } = await supabase.from('memories')
    .select('id,user_id,active,category,content,source,sensitivity,user_confirmed,created_at', { count: 'exact' })
    .eq('user_id', owner)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(start, start + memoryPageSize - 1);
  const current = await supabase.auth.getSession();
  if (current.error || current.data.session?.user?.id !== owner) throw Error('account_changed');
  if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) || count < 0 ||
      (expected !== undefined && expected !== count) || (page > 0 && start >= count) ||
      data.length !== Math.min(memoryPageSize, count - start) ||
      new Set(data.map(row => row.id)).size !== data.length ||
      data.some(row => !row.id || row.user_id !== owner || typeof row.active !== 'boolean' ||
        typeof row.category !== 'string' || typeof row.content !== 'string' || typeof row.source !== 'string' ||
        typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at)))) {
    throw Error('memory_page_unavailable');
  }
  return { rows: data as MemoryItem[], total: count };
}
