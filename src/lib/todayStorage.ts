import { supabase } from './supabase';
import type { Walk, DailyCheckin } from './types';
import type { WalkRecommendation } from './walkEngine';
import { walkToInsert } from './walkEngine';
import type { TodayOwnership } from './todayOwnership';

function unavailable(): never { throw new Error('today_unconfirmed'); }
function isOwnedWalk(row: Walk | null, owner: string, date: string): row is Walk {
  return Boolean(row?.id && row.user_id === owner && row.walk_date === date &&
    typeof row.passage_reference === 'string' && row.passage_reference);
}

export async function readTodayWalk(date: string, guard: TodayOwnership): Promise<Walk | null> {
  const { data, error } = await guard.run(signal => supabase.from('walks').select('*')
    .eq('user_id', guard.owner).eq('walk_date', date).abortSignal(signal).maybeSingle());
  if (error || (data && !isOwnedWalk(data, guard.owner, date))) unavailable();
  return data as Walk | null;
}

export async function createTodayWalk(date: string, rec: WalkRecommendation, guard: TodayOwnership): Promise<Walk> {
  const { data, error } = await guard.run(signal => supabase.from('walks')
    .insert({ ...walkToInsert(rec, date), user_id: guard.owner })
    .select('*').abortSignal(signal).maybeSingle());
  // Only a confirmed uniqueness conflict triggers a read of the winner. A
  // timeout or unknown result is not a failed insert and must never resend.
  if (error?.code === '23505') {
    const winner = await readTodayWalk(date, guard);
    if (!winner) return unavailable();
    return winner;
  }
  if (error || !isOwnedWalk(data, guard.owner, date)) return unavailable();
  return data;
}

export async function readTodayMemoryPreference(guard: TodayOwnership): Promise<boolean> {
  const { data, error } = await guard.run(signal => supabase.from('profiles')
    .select('id,memory_enabled').eq('id', guard.owner).abortSignal(signal).maybeSingle());
  // Missing or unavailable preference is never permission to remember.
  return !error && data?.id === guard.owner && data.memory_enabled === true;
}

export async function readRecentTodayWalks(guard: TodayOwnership): Promise<Walk[]> {
  const { data, error } = await guard.run(signal => supabase.from('walks').select('*')
    .eq('user_id', guard.owner).order('created_at', { ascending: false }).limit(10).abortSignal(signal));
  if (error || !Array.isArray(data) || data.some(row => row.user_id !== guard.owner)) return unavailable();
  return data as Walk[];
}

export async function updateTodayWalk(walk: Walk, rec: WalkRecommendation, guard: TodayOwnership): Promise<Walk> {
  if (walk.user_id !== guard.owner || !walk.id || !walk.walk_date || walk.status !== 'pending') return unavailable();
  const { data, error } = await guard.run(signal => supabase.from('walks').update({
    passage_reference: rec.passage_reference,
    reading_objective: rec.reading_objective,
    observation_prompt: rec.observation_prompt,
    estimated_minutes: rec.estimated_minutes,
  }).eq('id', walk.id).eq('user_id', guard.owner).eq('walk_date', walk.walk_date)
    .eq('passage_reference', walk.passage_reference).eq('status', 'pending')
    .select('*').abortSignal(signal).maybeSingle());
  if (error || !isOwnedWalk(data, guard.owner, walk.walk_date) || data.id !== walk.id ||
      data.passage_reference !== rec.passage_reference ||
      data.reading_objective !== rec.reading_objective ||
      data.observation_prompt !== rec.observation_prompt ||
      data.estimated_minutes !== rec.estimated_minutes) return unavailable();
  return data;
}

export async function storeTodayCheckin(
  checkin: Omit<DailyCheckin, 'id' | 'created_at'>, guard: TodayOwnership,
): Promise<void> {
  const { data, error } = await guard.run(signal => supabase.from('daily_checkins')
    .insert({ ...checkin, user_id: guard.owner }).select('id,user_id,mood,context_text,remember_context')
    .abortSignal(signal).maybeSingle());
  if (error || !data?.id || data.user_id !== guard.owner || data.mood !== checkin.mood ||
      data.context_text !== checkin.context_text || data.remember_context !== checkin.remember_context) unavailable();
}

export async function storeTodayMemory(body: string, guard: TodayOwnership): Promise<boolean> {
  // Re-read the permission after the primary check-in; a stale profile prop
  // is not sufficient. A separate server transaction is still authoritative.
  if (!(await readTodayMemoryPreference(guard))) return false;
  const { data, error } = await guard.run(signal => supabase.from('memories').insert({
    user_id: guard.owner, category: 'life', content: body, source: 'checkin',
    active: true, user_confirmed: true, sensitivity: 'medium',
  }).select('id,user_id,content,active,user_confirmed').abortSignal(signal).maybeSingle());
  if (error || !data?.id || data.user_id !== guard.owner || data.content !== body ||
      data.active !== true || data.user_confirmed !== true) unavailable();
  return true;
}
