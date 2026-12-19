import { supabase } from '@/lib/supabase';

// Row policies can turn a denied deletion into a successful zero-row result.
// Only complete the confirmation after the same owner sees an empty list.
export async function deleteOwnedMemories(ownerId: string, signal: AbortSignal): Promise<void> {
  const checkOwner = async () => {
    const { data, error } = await supabase.auth.getUser();
    if (!ownerId || signal.aborted || error || data.user?.id !== ownerId) throw new Error('account_changed');
  };
  await checkOwner();
  if (signal.aborted) throw new Error('account_changed');
  const { error } = await supabase.from('memories')
    .delete().eq('user_id', ownerId).abortSignal(signal);
  if (error || signal.aborted) throw new Error('delete_failed');
  const remaining = await supabase.from('memories')
    .select('id').eq('user_id', ownerId).limit(1).abortSignal(signal);
  if (remaining.error || remaining.data?.length !== 0) throw new Error('delete_unconfirmed');
  await checkOwner();
}
