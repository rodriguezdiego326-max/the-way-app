// Completed-job IDs only; callers must exclude cancelled/resumable jobs. no audio, transcript text, tokens, email or timestamps.
export interface CleanupQueueStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_JOBS = 100;
const closedAccounts = new Set<string>();
const drains = new Map<string, Promise<void>>();
function key(owner: string) { if (!UUID.test(owner)) throw new Error('Invalid cleanup account'); return `solapath.transcriptionCleanup.v1.${owner}`; }
function read(storage: CleanupQueueStorage, owner: string): string[] {
  const raw = storage.getItem(key(owner));
  if (raw === null) return [];
  if (raw.length > 5000) throw new Error('Invalid cleanup queue');
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || value.length > MAX_JOBS || value.some(id => typeof id !== 'string' || !UUID.test(id)) || new Set(value).size !== value.length) throw new Error('Invalid cleanup queue');
  return value as string[];
}
export function rememberTerminalCleanup(storage: CleanupQueueStorage, owner: string, job: string): void {
  if (!UUID.test(job)) throw new Error('Invalid cleanup job');
  if (closedAccounts.has(owner)) throw new Error('Cleanup account closed');
  const jobs = read(storage, owner);
  if (jobs.includes(job)) return;
  if (jobs.length >= MAX_JOBS) throw new Error('Cleanup queue is full');
  storage.setItem(key(owner), JSON.stringify([...jobs, job]));
}
export function retryTerminalCleanup(storage: CleanupQueueStorage, owner: string, currentOwner: () => Promise<string | null>, remove: (job: string) => Promise<void>): Promise<void> {
  key(owner);
  const pending = drains.get(owner);
  if (pending) return pending;
  const work = (async () => {
    // Bound work per foreground event; unread work stays durable for the next event.
    for (const job of read(storage, owner).slice(0, 10)) {
      if (closedAccounts.has(owner) || await currentOwner() !== owner) throw new Error('Cleanup account changed');
      await remove(job);
      if (closedAccounts.has(owner) || await currentOwner() !== owner) throw new Error('Cleanup account changed');
      const remaining = read(storage, owner).filter(id => id !== job);
      if (remaining.length) storage.setItem(key(owner), JSON.stringify(remaining));
      else storage.removeItem(key(owner));
    }
  })();
  drains.set(owner, work);
  void work.finally(() => { if (drains.get(owner) === work) drains.delete(owner); }).catch(() => undefined);
  return work;
}

// Called only after confirmed server deletion. Do not use on ordinary sign-out.
export function clearClosedAccountCleanup(storage: CleanupQueueStorage, owner: string): void {
  const storageKey = key(owner);
  closedAccounts.add(owner);
  storage.removeItem(storageKey);
}
export function exportCleanupQueue(storage: CleanupQueueStorage, owner: string): { job_id: string }[] {
  return read(storage, owner).map(job_id => ({ job_id }));
}
