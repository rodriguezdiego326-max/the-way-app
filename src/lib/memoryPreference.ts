import { supabase } from '@/lib/supabase';

export async function saveMemoryPreference(ownerId: string, enabled: boolean) {
  const actor = await supabase.auth.getUser();
  if (!ownerId || actor.error || actor.data.user?.id !== ownerId) throw new Error('account_changed');
  const { data, error } = await supabase.from('profiles')
    .update({ memory_enabled: enabled }).eq('id', ownerId).select('id,memory_enabled').maybeSingle();
  if (error || data?.id !== ownerId || data.memory_enabled !== enabled) throw new Error('memory_unconfirmed');
  const current = await supabase.auth.getSession();
  if (current.error || current.data.session?.user?.id !== ownerId) throw new Error('account_changed');
  return enabled;
}

// Request the affected record so a policy-filtered write cannot look successful.
export async function changeOwnedMemory(ownerId: string, id: string, action: 'delete' | boolean) {
  const actor = await supabase.auth.getUser();
  if (!ownerId || !id || actor.error || actor.data.user?.id !== ownerId) throw new Error('account_changed');
  const table = supabase.from('memories');
  const change = action === 'delete' ? table.delete() : table.update({ active: action });
  const { data, error } = await change.eq('user_id', ownerId).eq('id', id).select('id,active').maybeSingle();
  if (error || data?.id !== id || (action !== 'delete' && data.active !== action)) throw new Error('memory_unconfirmed');
  const current = await supabase.auth.getSession();
  if (current.error || current.data.session?.user?.id !== ownerId) throw new Error('account_changed');
}
