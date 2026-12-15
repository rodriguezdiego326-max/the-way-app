const DB_NAME = 'solapath-sermon-assistant';
export const SERMON_RECORDING_DB_VERSION = 4;
const DB_VERSION = SERMON_RECORDING_DB_VERSION;
const META_STORE = 'recordings';
const LEGACY_AUDIO_STORE = 'audio';
const TRANSCRIPT_STORE = 'transcripts';
const INSIGHTS_STORE = 'insights';
const CAPTURE_STORE = 'captureIntents';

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
  const db = await openDb();
  const tx = db.transaction([CAPTURE_STORE, META_STORE], 'readwrite');
  const done = transactionDone(tx);
  try {
    if (await requestToPromise(tx.objectStore(META_STORE).get(id))) throw new Error('Capture already exists');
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
  const tx = db.transaction([CAPTURE_STORE, META_STORE], 'readwrite');
  const done = transactionDone(tx);
  const captures = tx.objectStore(CAPTURE_STORE), recordings = tx.objectStore(META_STORE);
  try {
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
  const tx = db.transaction(CAPTURE_STORE, 'readwrite');
  const done = transactionDone(tx), store = tx.objectStore(CAPTURE_STORE);
  try {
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
  const db = await openDb();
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
  const tx = db.transaction(META_STORE, 'readwrite');
  tx.objectStore(META_STORE).put(meta);
  await transactionDone(tx);
  return meta;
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
  const tx = db.transaction([TRANSCRIPT_STORE, INSIGHTS_STORE], 'readwrite');
  tx.objectStore(TRANSCRIPT_STORE).put(transcript);
  tx.objectStore(INSIGHTS_STORE).delete(transcript.recordingId);
  await transactionDone(tx);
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

export async function saveSermonInsights(record: SermonInsightsRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(INSIGHTS_STORE, 'readwrite');
  tx.objectStore(INSIGHTS_STORE).put(record);
  await transactionDone(tx);
}

export async function deleteSermonInsights(recordingId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(INSIGHTS_STORE, 'readwrite');
  tx.objectStore(INSIGHTS_STORE).delete(recordingId);
  await transactionDone(tx);
}

// One readonly IndexedDB transaction: ownership and linked text/insights are
// taken from the same snapshot, never by scanning ownerless child stores.
export async function readOwnedSermonSnapshot(profileId: string): Promise<{
  recordings: { meta: SermonRecordingMeta; transcript: SermonTranscript | null; insights: SermonInsightsRecord | null }[];
  captures: SermonCaptureIntent[];
}> {
  if (!CAPTURE_UUID.test(profileId)) throw new Error('Invalid recording owner');
  const db = await openDb();
  const tx = db.transaction([META_STORE, CAPTURE_STORE, TRANSCRIPT_STORE, INSIGHTS_STORE], 'readonly');
  const done = transactionDone(tx);
  const max = 1000;
  try {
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
