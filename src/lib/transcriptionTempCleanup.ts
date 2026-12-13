// Only completed/cancelled/failed job cleanup calls this helper. It grants no ownership.
interface TemporaryAudioStore {
  list(path: string, options: { limit: number; offset: number; sortBy: { column: string; order: string } }): Promise<{ data: { name: string }[] | null; error: unknown }>;
  remove(paths: string[]): Promise<{ error: unknown }>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PART = /^part-(0|[1-9][0-9]*)\.m4a$/;
const LIMIT = 100;
const MAX_FILES = 10000;

export async function removeTemporaryCloudAudio(store: TemporaryAudioStore, userId: string, jobId: string): Promise<void> {
  if (!UUID.test(userId) || !UUID.test(jobId)) throw new Error('Invalid temporary audio scope');
  const folder = `${userId}/${jobId}`;
  const removed = new Set<string>();
  // Always read page zero after deletion: advancing an offset would skip shifted rows.
  for (;;) {
    const { data, error } = await store.list(folder, { limit: LIMIT, offset: 0, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error('Temporary audio listing failed');
    if (!Array.isArray(data) || data.length > LIMIT) throw new Error('Invalid temporary audio listing');
    if (data.length === 0) return;
    const names = data.map(file => file?.name);
    if (names.some(name => typeof name !== 'string' || !PART.test(name) || removed.has(name)) || new Set(names).size !== names.length) {
      throw new Error('Unsafe or non-progressing temporary audio listing');
    }
    if (removed.size + names.length > MAX_FILES) throw new Error('Temporary audio cleanup limit exceeded');
    const result = await store.remove(names.map(name => `${folder}/${name}`));
    if (result.error) throw new Error('Temporary audio removal failed');
    names.forEach(name => removed.add(name));
  }
}
