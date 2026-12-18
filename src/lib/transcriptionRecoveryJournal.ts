// Device-only recovery metadata. Never store audio, text, access tokens, or credentials.
// One entry per owner/recording, written before preparing or registering a job.
// Keep ambiguous dispatches until an exact persisted part is found or the job is closed.
import type { CleanupQueueStorage } from '@/lib/transcriptionCleanupQueue';

export interface RecoveryEntry {
  recordingId: string;
  jobId: string;
  pendingPart: number | null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ENTRIES = 100;
const closedOwners = new Set<string>();
function key(owner: string) {
  if (!UUID.test(owner)) throw new Error('Invalid recovery owner');
  return `solapath.transcriptionRecovery.v1.${owner}`;
}
function validEntry(entry: unknown): entry is RecoveryEntry {
  if (typeof entry !== 'object' || entry === null) return false;
  const e = entry as RecoveryEntry;
  return Object.keys(e).length === 3 &&
    typeof e.recordingId === 'string' && UUID.test(e.recordingId) &&
    typeof e.jobId === 'string' && UUID.test(e.jobId) &&
    (e.pendingPart === null || (Number.isInteger(e.pendingPart) && e.pendingPart >= 0 && e.pendingPart < 12));
}
export function listRecovery(storage: CleanupQueueStorage, owner: string): RecoveryEntry[] {
  const raw = storage.getItem(key(owner));
  if (raw === null) return [];
  if (raw.length > 15000) throw new Error('Invalid recovery journal');
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || value.length > MAX_ENTRIES || !value.every(validEntry) ||
      new Set(value.map(e => e.recordingId)).size !== value.length ||
      new Set(value.map(e => e.jobId)).size !== value.length) throw new Error('Invalid recovery journal');
  return value;
}
function write(storage: CleanupQueueStorage, owner: string, entries: RecoveryEntry[]) {
  if (closedOwners.has(owner)) throw new Error('Recovery owner closed');
  // A pending part must survive a restart before dispatch can begin.
  const k = key(owner);
  const expected = entries.length ? JSON.stringify(entries) : null;
  if (expected === null) storage.removeItem(k);
  else storage.setItem(k, expected);
  if (storage.getItem(k) !== expected) throw new Error('Recovery journal write failed');
}
export function rememberRecovery(storage: CleanupQueueStorage, owner: string, recordingId: string, jobId: string) {
  const entry = { recordingId, jobId, pendingPart: null };
  const entries = listRecovery(storage, owner);
  if (!validEntry(entry) || entries.length >= MAX_ENTRIES ||
      entries.some(e => e.recordingId === recordingId || e.jobId === jobId)) throw new Error('Recovery is pending');
  write(storage, owner, [...entries, entry]);
}
export function pendingDispatch(storage: CleanupQueueStorage, owner: string, jobId: string): number | null {
  const entry = listRecovery(storage, owner).find(e => e.jobId === jobId);
  if (!entry || closedOwners.has(owner)) throw new Error('Recovery intent missing');
  return entry.pendingPart;
}
export function setPendingDispatch(storage: CleanupQueueStorage, owner: string, jobId: string, part: number | null) {
  const entries = listRecovery(storage, owner);
  const entry = entries.find(e => e.jobId === jobId);
  if (!entry || (part !== null && entry.pendingPart !== null)) throw new Error('Recovery intent missing or dispatch pending');
  const next = { ...entry, pendingPart: part };
  if (!validEntry(next)) throw new Error('Invalid recovery part');
  write(storage, owner, entries.map(e => e.jobId === jobId ? next : e));
}
export function forgetRecovery(storage: CleanupQueueStorage, owner: string, jobId: string) {
  write(storage, owner, listRecovery(storage, owner).filter(e => e.jobId !== jobId));
}
// Confirmed account deletion only, never sign-out.
export function clearClosedRecovery(storage: CleanupQueueStorage, owner: string) {
  closedOwners.add(owner);
  storage.removeItem(key(owner));
}
