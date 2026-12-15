const DB_NAME = 'solapath-sermon-assistant';
export const SERMON_RECORDING_DB_VERSION = 5;
const DB_VERSION = SERMON_RECORDING_DB_VERSION;
const META_STORE = 'recordings';
const LEGACY_AUDIO_STORE = 'audio';
const TRANSCRIPT_STORE = 'transcripts';
const INSIGHTS_STORE = 'insights';
const CAPTURE_STORE = 'captureIntents';
const DELETION_STORE = 'recordingDeletionIntents';

export interface SermonRecordingMeta {
  id: string;
  profileId: string;
  title: string | null;
  preacher: string | null;
  serviceName: string | null;
  startedAt: string;
  createdAt: string;
  durationMs: number;
  fileName: string | null;
}

export interface SermonRecordingDetails {
  title: string | null;
  preacher: string | null;
  serviceName: string | null;
}

export interface SermonTranscript {
  recordingId: string;
  text: string;
  createdAt: string;
}

export interface SermonInsights {
  summary: string;
  mainPoints: { title: string; summary: string }[];
  scriptureReferences: { reference: string; context: string; confidence: 'explicit' | 'likely' }[];
  applicationTakeaways: string[];
  reflectionQuestions: string[];
  limitations: string[];
  generatedAt: string;
  modelVersion: string;
}

export interface SermonInsightsRecord {
  recordingId: string;
  transcriptFingerprint: string;
  insights: SermonInsights;
  createdAt: string;
  language?: 'en' | 'es';
}

export interface SermonCaptureIntent {
  id: string;
  profileId: string;
  fileName: string;
  startedAt: string;
}

export interface SermonDeletionIntent {
  id: string;
  profileId: string;
  fileName: string | null;
  kind: 'recording' | 'capture';
  remoteClosed: boolean;
}

export interface NewSermonRecording {
  profileId: string;
  fileName: string;
  durationMs: number;
  startedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          const meta = db.createObjectStore(META_STORE, { keyPath: 'id' });
          meta.createIndex('profileId', 'profileId', { unique: false });
        }
        if (!db.objectStoreNames.contains(LEGACY_AUDIO_STORE)) {
          db.createObjectStore(LEGACY_AUDIO_STORE);
        }
        if (!db.objectStoreNames.contains(TRANSCRIPT_STORE)) {
          db.createObjectStore(TRANSCRIPT_STORE, { keyPath: 'recordingId' });
        }
        if (!db.objectStoreNames.contains(CAPTURE_STORE)) {
          const captures = db.createObjectStore(CAPTURE_STORE, { keyPath: 'id' });
          captures.createIndex('profileId', 'profileId', { unique: false });
        }
        if (!db.objectStoreNames.contains(INSIGHTS_STORE)) {
          db.createObjectStore(INSIGHTS_STORE, { keyPath: 'recordingId' });
        }
        for (const name of [META_STORE, CAPTURE_STORE]) {
          const store = request.transaction!.objectStore(name);
          if (!store.indexNames.contains('fileName')) store.createIndex('fileName', 'fileName');
        }
        if (!db.objectStoreNames.contains(DELETION_STORE)) {
          db.createObjectStore(DELETION_STORE, { keyPath: 'id' }).createIndex('profileId', 'profileId');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const CAPTURE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// In-process gate for an explicitly confirmed account deletion. Durable
// per-record journals (below) survive process termination; no persistent
// account tombstone or new retention period is introduced.
const erasingOwners = new Set<string>();
const closedOwners = new Set<string>();
export function isSermonAccountErasureActive(owner: string): boolean {
  return erasingOwners.has(owner) || closedOwners.has(owner);
}
export function acquireSermonAccountErasure(owner: string): (confirmed?: boolean) => void {
  if (!CAPTURE_UUID.test(owner) || isSermonAccountErasureActive(owner)) throw new Error('Recording erasure unavailable');
  erasingOwners.add(owner);
  let released = false;
  return (confirmed = false) => {
    if (released) return;
    released = true;
    if (confirmed) closedOwners.add(owner);
    erasingOwners.delete(owner);
  };
}
function requireRecordingWritesAllowed(owner: string) {
  if (isSermonAccountErasureActive(owner)) throw new Error('Recording erasure pending');
}

function validateCapture(intent: SermonCaptureIntent) {
  if (!CAPTURE_UUID.test(intent.id) || !CAPTURE_UUID.test(intent.profileId) ||
      intent.fileName !== `${intent.id}.m4a` ||
      !Number.isFinite(Date.parse(intent.startedAt))) throw new Error('Invalid capture intent');
}

// Persist owner and exact filename before any native side effect. IDB transaction
// completion, not the request success event, is the handoff boundary.
export async function beginSermonCapture(profileId: string, id = crypto.randomUUID()): Promise<SermonCaptureIntent> {
  const intent = { id, profileId, fileName: `${id}.m4a`, startedAt: new Date().toISOString() };
  validateCapture(intent);
  requireRecordingWritesAllowed(profileId);
  const db = await openDb();
  requireRecordingWritesAllowed(profileId);
  const tx = db.transaction([CAPTURE_STORE, META_STORE, DELETION_STORE], 'readwrite');
  const done = transactionDone(tx);
  try {
    if (await requestToPromise(tx.objectStore(DELETION_STORE).get(id)) || await requestToPromise(tx.objectStore(META_STORE).get(id)) ||
        await requestToPromise(tx.objectStore(META_STORE).index('fileName').count(intent.fileName)) ||
        await requestToPromise(tx.objectStore(CAPTURE_STORE).index('fileName').count(intent.fileName))) throw new Error('Capture already exists');
    requireRecordingWritesAllowed(profileId);
    await requestToPromise(tx.objectStore(CAPTURE_STORE).add(intent));
    await done;
    return intent;
  } catch (error) {
    try { tx.abort(); } catch { /* already complete */ }
    await done.catch(() => undefined);
    throw error;
  }
}

export async function listSermonCaptureIntents(profileId: string): Promise<SermonCaptureIntent[]> {
  if (!CAPTURE_UUID.test(profileId)) throw new Error('Invalid capture owner');
  const db = await openDb();
  const tx = db.transaction(CAPTURE_STORE, 'readonly');
  const rows = await requestToPromise<SermonCaptureIntent[]>(tx.objectStore(CAPTURE_STORE).index('profileId').getAll(profileId));
  for (const row of rows) { validateCapture(row); if (row.profileId !== profileId) throw new Error('Capture owner mismatch'); }
  return rows;
}

// Atomic, idempotent adoption. Never overwrite an existing recording or details.
export async function finishSermonCapture(intent: SermonCaptureIntent, durationMs: number): Promise<SermonRecordingMeta> {
  validateCapture(intent);
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new Error('Invalid capture duration');
  const db = await openDb();
  const tx = db.transaction([CAPTURE_STORE, META_STORE, DELETION_STORE], 'readwrite');
  const done = transactionDone(tx);
  const captures = tx.objectStore(CAPTURE_STORE), recordings = tx.objectStore(META_STORE);
  try {
    if (await requestToPromise(tx.objectStore(DELETION_STORE).get(intent.id))) throw new Error('Capture deletion pending');
    const saved = await requestToPromise<SermonRecordingMeta | undefined>(recordings.get(intent.id));
    const pending = await requestToPromise<SermonCaptureIntent | undefined>(captures.get(intent.id));
    if (pending && (pending.profileId !== intent.profileId || pending.fileName !== intent.fileName || pending.startedAt !== intent.startedAt)) throw new Error('Capture owner mismatch');
    if (saved) {
      if (saved.profileId !== intent.profileId || saved.fileName !== intent.fileName) throw new Error('Recording owner mismatch');
      if (pending) captures.delete(intent.id);
      await done;
      return saved;
    }
    if (!pending) throw new Error('Capture intent missing');
    const meta: SermonRecordingMeta = {
      id: intent.id, profileId: intent.profileId, title: null, preacher: null, serviceName: null,
      startedAt: intent.startedAt, createdAt: new Date().toISOString(), durationMs, fileName: intent.fileName,
    };
    recordings.add(meta);
    captures.delete(intent.id);
    await done;
    return meta;
  } catch (error) {
    try { tx.abort(); } catch { /* already complete */ }
    await done.catch(() => undefined);
    throw error;
  }
}

// Only after an explicit, confirmed native discard or proven pre-capture denial.
export async function forgetSermonCapture(intent: SermonCaptureIntent): Promise<void> {
  validateCapture(intent);
  const db = await openDb();
  const tx = db.transaction([CAPTURE_STORE, DELETION_STORE], 'readwrite');
  const done = transactionDone(tx), store = tx.objectStore(CAPTURE_STORE);
  try {
    if (await requestToPromise(tx.objectStore(DELETION_STORE).get(intent.id))) throw new Error('Capture deletion pending');
    const pending = await requestToPromise<SermonCaptureIntent | undefined>(store.get(intent.id));
    if (pending && (pending.profileId !== intent.profileId || pending.fileName !== intent.fileName || pending.startedAt !== intent.startedAt)) throw new Error('Capture owner mismatch');
    if (pending) store.delete(intent.id);
    await done;
  } catch (error) {
    try { tx.abort(); } catch { /* already complete */ }
    await done.catch(() => undefined);
    throw error;
  }
}

export async function saveSermonRecording(input: NewSermonRecording): Promise<SermonRecordingMeta> {
  requireRecordingWritesAllowed(input.profileId);
  const db = await openDb();
  requireRecordingWritesAllowed(input.profileId);
  const meta: SermonRecordingMeta = {
    id: crypto.randomUUID(),
    profileId: input.profileId,
    title: null,
    preacher: null,
    serviceName: null,
    startedAt: input.startedAt,
    createdAt: new Date().toISOString(),
    durationMs: input.durationMs,
    fileName: input.fileName,
  };
  const tx = db.transaction([META_STORE, CAPTURE_STORE], 'readwrite');
  const done = transactionDone(tx);
  try {
    if (await requestToPromise(tx.objectStore(META_STORE).index('fileName').count(meta.fileName!)) ||
        await requestToPromise(tx.objectStore(CAPTURE_STORE).index('fileName').count(meta.fileName!))) throw new Error('Ambiguous recording filename');
    requireRecordingWritesAllowed(input.profileId);
    tx.objectStore(META_STORE).add(meta);
    await done;
    return meta;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}

export async function listSermonRecordings(profileId: string): Promise<SermonRecordingMeta[]> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, 'readonly');
  const rows = await requestToPromise<SermonRecordingMeta[]>(
    tx.objectStore(META_STORE).index('profileId').getAll(profileId),
  );
  return rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function getSermonRecording(
  id: string,
): Promise<{ meta: SermonRecordingMeta; legacyBlob: Blob | null } | null> {
  const db = await openDb();
  const tx = db.transaction([META_STORE, LEGACY_AUDIO_STORE], 'readonly');
  const meta = await requestToPromise<SermonRecordingMeta | undefined>(tx.objectStore(META_STORE).get(id));
  if (!meta) return null;
  const legacyBlob = meta.fileName
    ? null
    : (await requestToPromise<Blob | undefined>(tx.objectStore(LEGACY_AUDIO_STORE).get(id))) ?? null;
  return { meta, legacyBlob };
}

export async function updateSermonRecordingDetails(id: string, details: SermonRecordingDetails): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, 'readwrite');
  const store = tx.objectStore(META_STORE);
  const existing = await requestToPromise<SermonRecordingMeta | undefined>(store.get(id));
  if (!existing) throw new Error('Recording not found');
  store.put({ ...existing, ...details });
  await transactionDone(tx);
}

export async function deleteSermonRecordingMeta(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META_STORE, LEGACY_AUDIO_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite');
  tx.objectStore(META_STORE).delete(id);
  tx.objectStore(LEGACY_AUDIO_STORE).delete(id);
  tx.objectStore(TRANSCRIPT_STORE).delete(id);
  tx.objectStore(INSIGHTS_STORE).delete(id);
  await transactionDone(tx);
}

export async function getSermonTranscript(recordingId: string): Promise<SermonTranscript | null> {
  const db = await openDb();
  const tx = db.transaction(TRANSCRIPT_STORE, 'readonly');
  const row = await requestToPromise<SermonTranscript | undefined>(tx.objectStore(TRANSCRIPT_STORE).get(recordingId));
  return row ?? null;
}

export async function saveSermonTranscript(transcript: SermonTranscript): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META_STORE, DELETION_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite');
  const done = transactionDone(tx);
  try {
    if (!await requestToPromise(tx.objectStore(META_STORE).get(transcript.recordingId)) ||
        await requestToPromise(tx.objectStore(DELETION_STORE).get(transcript.recordingId))) throw new Error('Recording unavailable');
    tx.objectStore(TRANSCRIPT_STORE).put(transcript);
    tx.objectStore(INSIGHTS_STORE).delete(transcript.recordingId);
    await done;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}

export async function deleteSermonTranscript(recordingId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite');
  tx.objectStore(TRANSCRIPT_STORE).delete(recordingId);
  tx.objectStore(INSIGHTS_STORE).delete(recordingId);
  await transactionDone(tx);
}

export async function getSermonInsights(recordingId: string): Promise<SermonInsightsRecord | null> {
  const db = await openDb();
  const tx = db.transaction(INSIGHTS_STORE, 'readonly');
  const row = await requestToPromise<SermonInsightsRecord | undefined>(tx.objectStore(INSIGHTS_STORE).get(recordingId));
  return row ?? null;
}

export async function saveSermonInsights(
  record: SermonInsightsRecord,
  ownerId: string,
  expectedTranscript: SermonTranscript,
  signal?: AbortSignal,
): Promise<void> {
  const db = await openDb();
  signal?.throwIfAborted();
  const tx = db.transaction([META_STORE, DELETION_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite');
  const done = transactionDone(tx);
  try {
    const meta = await requestToPromise<SermonRecordingMeta | undefined>(tx.objectStore(META_STORE).get(record.recordingId));
    if (meta?.profileId !== ownerId ||
        await requestToPromise(tx.objectStore(DELETION_STORE).get(record.recordingId))) throw new Error('Recording unavailable');
    const transcript = await requestToPromise<SermonTranscript | undefined>(tx.objectStore(TRANSCRIPT_STORE).get(record.recordingId));
    if (!transcript || expectedTranscript.recordingId !== record.recordingId ||
        transcript.text !== expectedTranscript.text || transcript.createdAt !== expectedTranscript.createdAt) {
      throw new Error('Transcript changed before saving Insights');
    }
    signal?.throwIfAborted();
    tx.objectStore(INSIGHTS_STORE).put(record);
    await done;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}

// One readonly IndexedDB transaction: ownership and linked text/insights are
// taken from the same snapshot, never by scanning ownerless child stores.
export async function readOwnedSermonSnapshot(profileId: string): Promise<{
  recordings: { meta: SermonRecordingMeta; transcript: SermonTranscript | null; insights: SermonInsightsRecord | null }[];
  captures: SermonCaptureIntent[];
}> {
  if (!CAPTURE_UUID.test(profileId)) throw new Error('Invalid recording owner');
  const db = await openDb();
  const tx = db.transaction([META_STORE, CAPTURE_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE, DELETION_STORE], 'readonly');
  const done = transactionDone(tx);
  const max = 1000;
  try {
    if (await requestToPromise(tx.objectStore(DELETION_STORE).index('profileId').count(profileId))) throw new Error('Recording deletion pending');
    const metas = await requestToPromise<SermonRecordingMeta[]>(tx.objectStore(META_STORE).index('profileId').getAll(profileId, max + 1));
    const captures = await requestToPromise<SermonCaptureIntent[]>(tx.objectStore(CAPTURE_STORE).index('profileId').getAll(profileId, max + 1));
    if (metas.length + captures.length > max) throw new Error('Recording export limit');
    const recordings = [];
    const ids = new Set<string>();
    for (const meta of metas) {
      if (meta.profileId !== profileId || !CAPTURE_UUID.test(meta.id) || ids.has(meta.id)) throw new Error('Recording identity mismatch');
      ids.add(meta.id);
      const transcript = await requestToPromise<SermonTranscript | undefined>(tx.objectStore(TRANSCRIPT_STORE).get(meta.id));
      const insights = await requestToPromise<SermonInsightsRecord | undefined>(tx.objectStore(INSIGHTS_STORE).get(meta.id));
      if ((transcript && transcript.recordingId !== meta.id) || (insights && insights.recordingId !== meta.id)) throw new Error('Recording child mismatch');
      recordings.push({ meta, transcript: transcript ?? null, insights: insights ?? null });
    }
    for (const capture of captures) {
      validateCapture(capture);
      if (capture.profileId !== profileId || ids.has(capture.id)) throw new Error('Capture identity mismatch');
      ids.add(capture.id);
    }
    await done;
    return { recordings, captures };
  } catch (error) {
    try { tx.abort(); } catch { /* already complete */ }
    await done.catch(() => undefined);
    throw error;
  }
}

// Exact owner/record identity and unique native filename are validated within
// every journal transaction. Ambiguous legacy filenames are not erased.
function validateDeletion(intent: SermonDeletionIntent) {
  if (!CAPTURE_UUID.test(intent.id) || !CAPTURE_UUID.test(intent.profileId) ||
      !['recording', 'capture'].includes(intent.kind) || typeof intent.remoteClosed !== 'boolean' ||
      (intent.fileName !== null && (typeof intent.fileName !== 'string' || !/^[A-Za-z0-9_-]+\.m4a$/.test(intent.fileName))) ||
      (intent.kind === 'capture' && (intent.fileName !== intent.id + '.m4a' || !intent.remoteClosed))) throw new Error('Invalid deletion intent');
}
// Compare filenames conservatively even on a case-insensitive filesystem.
// Index keys are inspected without reading unrelated recording contents.
function countFilenameAliases(index: IDBIndex, fileName: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = index.openKeyCursor();
    let count = 0;
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || count > 1) { resolve(count); return; }
      if (typeof cursor.key === 'string' && cursor.key.toLowerCase() === fileName.toLowerCase()) count++;
      cursor.continue();
    };
  });
}
async function verifyDeletionBinding(tx: IDBTransaction, intent: SermonDeletionIntent) {
  validateDeletion(intent);
  const metas = tx.objectStore(META_STORE), captures = tx.objectStore(CAPTURE_STORE);
  const meta = await requestToPromise<SermonRecordingMeta | undefined>(metas.get(intent.id));
  const capture = await requestToPromise<SermonCaptureIntent | undefined>(captures.get(intent.id));
  if (intent.kind === 'recording') {
    if (!meta || capture || meta.profileId !== intent.profileId || meta.fileName !== intent.fileName) throw new Error('Recording owner mismatch');
  } else {
    if (meta || !capture || capture.profileId !== intent.profileId || capture.fileName !== intent.fileName) throw new Error('Capture owner mismatch');
    validateCapture(capture);
  }
  if (intent.fileName) {
    const metaCount = await countFilenameAliases(metas.index('fileName'), intent.fileName);
    const captureCount = await countFilenameAliases(captures.index('fileName'), intent.fileName);
    if (metaCount + captureCount !== 1) throw new Error('Ambiguous recording filename');
  }
}
const deletionStores = [META_STORE, CAPTURE_STORE, DELETION_STORE];
export async function beginSermonDeletion(owner: string, id: string, kind: SermonDeletionIntent['kind']): Promise<SermonDeletionIntent> {
  if (!CAPTURE_UUID.test(owner) || !CAPTURE_UUID.test(id)) throw new Error('Invalid deletion identity');
  const db = await openDb(), tx = db.transaction(deletionStores, 'readwrite'), done = transactionDone(tx);
  try {
    const store = tx.objectStore(DELETION_STORE);
    const existing = await requestToPromise<SermonDeletionIntent | undefined>(store.get(id));
    const record = await requestToPromise<SermonRecordingMeta | SermonCaptureIntent | undefined>(tx.objectStore(kind === 'recording' ? META_STORE : CAPTURE_STORE).get(id));
    if (!record || record.profileId !== owner) throw new Error('Recording owner mismatch');
    const intent = existing ?? { id, profileId: owner, fileName: record.fileName, kind, remoteClosed: kind === 'capture' };
    if (intent.profileId !== owner || intent.kind !== kind || intent.id !== id) throw new Error('Deletion owner mismatch');
    await verifyDeletionBinding(tx, intent);
    if (!existing) store.add(intent);
    await done;
    return intent;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}
export async function listSermonDeletions(owner: string): Promise<SermonDeletionIntent[]> {
  if (!CAPTURE_UUID.test(owner)) throw new Error('Invalid deletion owner');
  const db = await openDb(), tx = db.transaction(DELETION_STORE, 'readonly');
  const rows = await requestToPromise<SermonDeletionIntent[]>(tx.objectStore(DELETION_STORE).index('profileId').getAll(owner));
  for (const row of rows) { validateDeletion(row); if (row.profileId !== owner) throw new Error('Deletion owner mismatch'); }
  return rows;
}
export async function markSermonDeletionRemoteClosed(intent: SermonDeletionIntent): Promise<void> {
  const db = await openDb(), tx = db.transaction(deletionStores, 'readwrite'), done = transactionDone(tx);
  try {
    await verifyDeletionBinding(tx, intent);
    const store = tx.objectStore(DELETION_STORE), row = await requestToPromise<SermonDeletionIntent | undefined>(store.get(intent.id));
    if (!row || row.profileId !== intent.profileId || row.fileName !== intent.fileName || row.kind !== intent.kind) throw new Error('Deletion changed');
    store.put({ ...row, remoteClosed: true });
    await done;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}
export async function completeSermonDeletion(intent: SermonDeletionIntent): Promise<void> {
  const db = await openDb(), tx = db.transaction([...deletionStores, LEGACY_AUDIO_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite'), done = transactionDone(tx);
  try {
    await verifyDeletionBinding(tx, intent);
    const store = tx.objectStore(DELETION_STORE), row = await requestToPromise<SermonDeletionIntent | undefined>(store.get(intent.id));
    if (!row?.remoteClosed || row.profileId !== intent.profileId || row.fileName !== intent.fileName || row.kind !== intent.kind) throw new Error('Deletion not confirmed');
    for (const name of [META_STORE, CAPTURE_STORE, LEGACY_AUDIO_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE, DELETION_STORE]) tx.objectStore(name).delete(intent.id);
    await done;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}

// Explicit native-audio export can only use the exact unique filename of a
// completed owner recording; this read-only check does not load audio bytes.
export async function readOwnedAudioExportBinding(owner: string, recordingId: string): Promise<string> {
  if (!CAPTURE_UUID.test(owner) || !CAPTURE_UUID.test(recordingId)) throw new Error('Invalid recording owner');
  requireRecordingWritesAllowed(owner);
  const db = await openDb(), tx = db.transaction(deletionStores, 'readonly'), done = transactionDone(tx);
  try {
    const meta = await requestToPromise<SermonRecordingMeta | undefined>(tx.objectStore(META_STORE).get(recordingId));
    if (!meta?.fileName || meta.profileId !== owner || await requestToPromise(tx.objectStore(DELETION_STORE).get(recordingId))) {
      throw new Error('Recording unavailable');
    }
    await verifyDeletionBinding(tx, { id: recordingId, profileId: owner, fileName: meta.fileName, kind: 'recording', remoteClosed: false });
    await done;
    requireRecordingWritesAllowed(owner);
    return meta.fileName;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}

// Stage ALL exact known owner records/captures atomically before the first
// erasure effect. Existing intents keep their remoteClosed checkpoint. No
// unbound filename or child-store record is treated as owner evidence.
export async function stageSermonAccountErasure(owner: string, nativeAvailable: boolean): Promise<SermonDeletionIntent[]> {
  if (!CAPTURE_UUID.test(owner) || !erasingOwners.has(owner)) throw new Error('Account erasure not confirmed');
  const max = 1000;
  const db = await openDb(), tx = db.transaction(deletionStores, 'readwrite'), done = transactionDone(tx);
  try {
    const journal = tx.objectStore(DELETION_STORE);
    const recordings = await requestToPromise<SermonRecordingMeta[]>(tx.objectStore(META_STORE).index('profileId').getAll(owner, max + 1));
    const captures = await requestToPromise<SermonCaptureIntent[]>(tx.objectStore(CAPTURE_STORE).index('profileId').getAll(owner, max + 1));
    const existing = await requestToPromise<SermonDeletionIntent[]>(journal.index('profileId').getAll(owner, max + 1));
    if (recordings.length + captures.length > max || existing.length > max) throw new Error('Account erasure limit');
    const plans: SermonDeletionIntent[] = [];
    for (const [kind, rows] of [['recording', recordings], ['capture', captures]] as const) {
      for (const record of rows) {
        if (record.profileId !== owner) throw new Error('Recording owner mismatch');
        const prior = await requestToPromise<SermonDeletionIntent | undefined>(journal.get(record.id));
        const intent: SermonDeletionIntent = prior ?? { id: record.id, profileId: owner, fileName: record.fileName, kind, remoteClosed: kind === 'capture' };
        if (intent.profileId !== owner || intent.kind !== kind || intent.id !== record.id ||
            (intent.fileName !== null && !nativeAvailable)) throw new Error('Recording erasure unavailable');
        await verifyDeletionBinding(tx, intent);
        plans.push(intent);
        if (!prior) journal.add(intent);
      }
    }
    if (plans.length !== new Set(plans.map(row => row.id)).size ||
        existing.some(row => !plans.some(plan => plan.id === row.id))) throw new Error('Unresolved deletion binding');
    await done;
    return plans;
  } catch (error) {
    try { tx.abort(); } catch { /* already closed */ }
    await done.catch(() => undefined);
    throw error;
  }
}

export async function assertSermonAccountErased(owner: string): Promise<void> {
  if (!CAPTURE_UUID.test(owner) || !erasingOwners.has(owner)) throw new Error('Account erasure not confirmed');
  const db = await openDb(), tx = db.transaction(deletionStores, 'readonly'), done = transactionDone(tx);
  try {
    for (const name of deletionStores) {
      if (await requestToPromise(tx.objectStore(name).index('profileId').count(owner))) throw new Error('Recording erasure incomplete');
    }
    await done;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await done.catch(() => undefined); throw error; }
}
