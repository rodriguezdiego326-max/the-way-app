import { removeCloudAudio, queueTerminalAudioCleanup, retryTerminalAudioCleanup } from '@/lib/transcriptionCleanupRetry';
import { supabase } from '@/lib/supabase';
import { sermonRecorderNative, type TranscriptionAudioPart } from '@/lib/sermonRecorderNative';
import { saveSermonTranscript, deleteSermonTranscript, type SermonTranscript } from '@/lib/sermonRecordingStore';

const BUCKET = 'sermon-transcription-temp';
// Matches the transcript and part bounds in the database.
const MAX_PARTS = 12;
const PREVIOUS_TAIL_CHARS = 300;
const UPLOAD_RETRY_DELAYS_MS = [0, 2000, 5000];
const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const TRANSCRIPT_FAILURE_MESSAGE = "We couldn't finish the transcript. Your recording is safe on this device.";
export const TRANSCRIPT_CLEANUP_FAILURE_MESSAGE = "Temporary transcription cleanup is incomplete. Your original recording is safe. Please retry cleanup.";
export const TRANSCRIPT_SAVED_CLEANUP_MESSAGE = "Your transcript is saved. Temporary audio cleanup is incomplete. Retry cleanup without transcribing again.";
const SIGN_IN_MESSAGE = 'Please sign in again to transcribe this sermon.';
const NO_SPEECH_MESSAGE = "We couldn't find any speech in this recording.";

export class TranscriptionError extends Error {}
export class TranscriptionCleanupError extends TranscriptionError {
  constructor(readonly transcript: SermonTranscript) {
    super(TRANSCRIPT_SAVED_CLEANUP_MESSAGE);
  }
}
export class TranscriptionCancelledError extends Error {}
export class NoSpeechError extends TranscriptionError {}

export type TranscriptionFailureStage =
  | 'native_prepare_failed'
  | 'upload_failed'
  | 'edge_function_failed'
  | 'provider_failed'
  | 'finalization_failed';

type FailureDetail = Record<string, number>;

export class TranscriptionStageError extends TranscriptionError {
  stage: TranscriptionFailureStage;
  detail: FailureDetail;

  constructor(stage: TranscriptionFailureStage, detail: FailureDetail = {}) {
    super(TRANSCRIPT_FAILURE_MESSAGE);
    this.stage = stage;
    this.detail = detail;
  }
}

export type TranscriptionProgress =
  | { stage: 'preparing' }
  | { stage: 'uploading'; partIndex: number; partCount: number }
  | { stage: 'transcribing'; partIndex: number; partCount: number }
  | { stage: 'finalizing' };

export interface TranscriptionJob {
  recordingId: string;
  jobId: string;
  ownerId: string | null;
  token: string | null;
  parts: TranscriptionAudioPart[];
  texts: string[];
  cancelled: boolean;
  registered?: boolean;
  completedTranscript?: SermonTranscript;
  // Shipping screens bind an owner-scoped durable dispatch marker.
  durability?: { pending(): number | null; mark(part: number | null): void };
  preparing?: boolean;
}

export function createTranscriptionJob(recordingId: string): TranscriptionJob {
  return {
    recordingId,
    jobId: crypto.randomUUID(),
    ownerId: null,
    token: null,
    parts: [],
    texts: [],
    cancelled: false,
  };
}

function normalizeWord(word: string): string {
  return word.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function stitchTranscriptParts(parts: string[]): string {
  let result = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (!result) {
      result = part;
      continue;
    }
    const resultWords = result.split(/\s+/);
    const partWords = part.split(/\s+/);
    const maxOverlap = Math.min(40, resultWords.length, partWords.length);
    let overlap = 0;
    for (let size = maxOverlap; size >= 3; size--) {
      const tail = resultWords.slice(-size).map(normalizeWord).join(' ');
      const head = partWords.slice(0, size).map(normalizeWord).join(' ');
      if (tail.trim() && tail === head) {
        overlap = size;
        break;
      }
    }
    const remainder = partWords.slice(overlap).join(' ');
    if (remainder) result = `${result} ${remainder}`;
  }
  return result;
}

async function getSignedInUserId(): Promise<{ userId: string; accessToken: string }> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) throw new TranscriptionError(SIGN_IN_MESSAGE);
  return { userId: session.user.id, accessToken: session.access_token };
}

async function assertJobOwner(job: TranscriptionJob): Promise<void> {
  const { userId } = await getSignedInUserId();
  if (!job.ownerId || job.ownerId !== userId) throw new TranscriptionError(SIGN_IN_MESSAGE);
}

async function saveServerState(job: TranscriptionJob, userId: string, status: 'processing' | 'failed', failureCode: string | null = null) {
  await assertJobOwner(job);
  assertActive(job);
  const state = {
    status,
    part_count: job.parts.length || null,
    failure_code: failureCode,
    updated_at: new Date().toISOString(),
  };
  const table = supabase.from('sermon_transcripts');
  if (!job.registered) {
    if (status !== 'processing') throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
    const { error } = await table.upsert(
      { ...state, user_id: userId, recording_id: job.recordingId, current_job_id: job.jobId },
      { onConflict: 'user_id,recording_id', ...(job.durability ? { ignoreDuplicates: true } : {}) },
    );
    if (error) throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
    if (job.durability) {
      // A locally recovered job must not replace an unrelated current job.
      const { data, error: checkError } = await supabase.from('sermon_transcripts')
        .select('current_job_id').eq('user_id', userId).eq('recording_id', job.recordingId)
        .eq('current_job_id', job.jobId).maybeSingle();
      if (checkError || data?.current_job_id !== job.jobId) throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
    }
    job.registered = true;
  } else {
    // A delayed progress callback or retry must never recreate a closed or replaced job.
    const { data, error } = await table.update(state)
      .eq('user_id', userId).eq('recording_id', job.recordingId).eq('current_job_id', job.jobId)
      .in('status', ['processing', 'failed']).select('current_job_id').single();
    if (error || data?.current_job_id !== job.jobId) throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
  }
  if (job.cancelled) {
    await deleteServerRows(job);
    throw new TranscriptionCancelledError();
  }
}

async function deleteServerRows(job: TranscriptionJob) {
  await assertJobOwner(job);
  // Close the active-job row first. The FK cascades its parts and the
  // active-job database guard prevents any late part from recreating them.
  const { error: rowError } = await supabase.from('sermon_transcripts').delete().eq('recording_id', job.recordingId).eq('current_job_id', job.jobId).eq('user_id', job.ownerId);
  if (rowError) console.warn('Transcript job row could not be removed', rowError.message);
  await assertJobOwner(job);
  const { error: partsError } = await supabase.from('sermon_transcript_parts').delete().eq('job_id', job.jobId).eq('user_id', job.ownerId);
  if (partsError) console.warn('Transcript part rows could not be removed', partsError.message);
  return !partsError && !rowError;
}

async function removeLocalParts(job: TranscriptionJob) {
  if (job.preparing) return false;
  if (!job.token) return true;
  try {
    await sermonRecorderNative.cleanupTranscriptionParts({ token: job.token });
    return true;
  } catch (cause) {
    console.warn('Temporary local transcript parts could not be removed', cause);
    return false;
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadPart(job: TranscriptionJob, token: string, userId: string, accessToken: string, partIndex: number) {
  const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${userId}/${job.jobId}/part-${partIndex}.m4a`;
  for (let attempt = 0; ; attempt++) {
    await assertJobOwner(job);
    assertActive(job);
    try {
      const result = await sermonRecorderNative.uploadTranscriptionPart({
        jobId: job.jobId,
        token,
        partIndex,
        uploadUrl,
        accessToken,
        apiKey: SUPABASE_ANON_KEY,
      });
      if (result?.success !== true) throw new TranscriptionStageError('upload_failed', { partIndex });
      return;
    } catch {
      assertActive(job);
      if (attempt >= UPLOAD_RETRY_DELAYS_MS.length) throw new TranscriptionStageError('upload_failed', { partIndex });
      await delay(UPLOAD_RETRY_DELAYS_MS[attempt]);
      assertActive(job);
    }
  }
}

function assertActive(job: TranscriptionJob) {
  if (job.cancelled) throw new TranscriptionCancelledError();
}

async function prepareParts(job: TranscriptionJob, fileName: string, userId: string, onProgress: (p: TranscriptionProgress) => void) {
  onProgress({ stage: 'preparing' });
  job.preparing = true;
  let prepared;
  try {
    prepared = await sermonRecorderNative.prepareTranscriptionParts({
      fileName, ...(job.durability ? { token: job.jobId } : {}),
    });
  } finally { job.preparing = false; }
  if (job.durability && prepared.token !== job.jobId) {
    // The native bridge must use the journaled token; refuse an untracked upload.
    throw new TranscriptionStageError('native_prepare_failed');
  }
  job.token = prepared.token;
  if (!Array.isArray(prepared.parts) || !prepared.parts.length || prepared.parts.length > MAX_PARTS) {
    await removeLocalParts(job);
    throw new TranscriptionStageError('native_prepare_failed');
  }
  job.parts = prepared.parts;
  job.texts = [];
  if (job.cancelled) {
    await removeLocalParts(job);
    throw new TranscriptionCancelledError();
  }
  await saveServerState(job, userId, 'processing');
}

async function uploadPendingParts(job: TranscriptionJob, userId: string, accessToken: string, onProgress: (p: TranscriptionProgress) => void) {
  const token = job.token;
  if (!token) throw new TranscriptionStageError('upload_failed');
  const partCount = job.parts.length;
  const uncertainPart = job.durability?.pending();
  const pending = job.parts.map((_, index) => index).filter((index) => job.texts[index] === undefined && index !== uncertainPart);

  for (const index of pending) {
    assertActive(job);
    onProgress({ stage: 'uploading', partIndex: index + 1, partCount });
    await uploadPart(job, token, userId, accessToken, index);
    assertActive(job);
    await saveServerState(job, userId, 'processing');
  }
}

async function functionStageError(error: unknown, partIndex: number): Promise<TranscriptionStageError> {
  const response = (error as { context?: unknown } | null)?.context;
  if (!(response instanceof Response)) return new TranscriptionStageError('edge_function_failed', { partIndex });
  const body: unknown = await response.clone().json().catch(() => null);
  const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
  const stage = typeof code === 'string' && code.startsWith('provider_') ? 'provider_failed' : 'edge_function_failed';
  return new TranscriptionStageError(stage, { partIndex, httpStatus: response.status });
}

async function transcribeParts(job: TranscriptionJob, userId: string, onProgress: (p: TranscriptionProgress) => void) {
  const partCount = job.parts.length;
  for (let index = 0; index < partCount; index++) {
    if (job.texts[index] !== undefined) continue;
    assertActive(job);
    await assertJobOwner(job);
    onProgress({ stage: 'transcribing', partIndex: index + 1, partCount });
    if (job.durability) {
      const pending = job.durability.pending();
      if (pending !== null) {
        // A lost response is not proof the provider was never called.
        // Recover only an exact persisted result; otherwise leave the marker.
        if (pending !== index) throw new TranscriptionStageError('edge_function_failed', { partIndex: index });
        const { data: saved, error: lookupError } = await supabase.from('sermon_transcript_parts')
          .select('text').eq('user_id', userId).eq('recording_id', job.recordingId)
          .eq('job_id', job.jobId).eq('part_index', index).maybeSingle();
        await assertJobOwner(job);
        assertActive(job);
        if (lookupError || typeof saved?.text !== 'string') {
          throw new TranscriptionError('A previous transcription request could not be confirmed. Cancel to safely clear this job before starting again.');
        }
        job.durability.mark(null);
        job.texts[index] = saved.text;
        await saveServerState(job, userId, 'processing');
        continue;
      }
      // Persist before dispatch. A failing write is a hard stop.
      job.durability.mark(index);
    }
    const previousTail = stitchTranscriptParts(job.texts.slice(0, index)).slice(-PREVIOUS_TAIL_CHARS);
    const { data, error } = await supabase.functions.invoke<{ partIndex: number; text: string }>('transcribe-sermon-part', {
      body: {
        recordingId: job.recordingId,
        jobId: job.jobId,
        partIndex: index,
        partCount,
        storagePath: `${userId}/${job.jobId}/part-${index}.m4a`,
        previousTail,
      },
    });
    assertActive(job);
    if (error) {
      // The shipping Edge handler returns audio_missing before any provider call.
      // All other failures (including network and provider errors) are ambiguous.
      const response = (error as { context?: unknown }).context;
      if (job.durability && response instanceof Response && response.status === 404) {
        const body = await response.clone().json().catch(() => null);
        if (body?.error === 'audio_missing') job.durability.mark(null);
      }
      throw await functionStageError(error, index);
    }
    await assertJobOwner(job);
    assertActive(job);
    if (data?.partIndex !== index || typeof data.text !== 'string') {
      throw new TranscriptionStageError('edge_function_failed', { partIndex: index });
    }
    job.durability?.mark(null);
    job.texts[index] = data.text;
    await saveServerState(job, userId, 'processing');
  }
}

async function finalizeJob(job: TranscriptionJob, userId: string): Promise<SermonTranscript> {
  assertActive(job);
  await assertJobOwner(job);
  const text = stitchTranscriptParts(job.texts);
  if (!text) throw new NoSpeechError(NO_SPEECH_MESSAGE);
  const transcript: SermonTranscript = {
    recordingId: job.recordingId,
    text,
    createdAt: new Date().toISOString(),
  };
  await saveSermonTranscript(transcript);
  // Persistence is terminal even if the session disappears at the next check.
  job.completedTranscript = transcript;
  await assertJobOwner(job);
  if (job.cancelled) {
    await deleteSermonTranscript(job.recordingId);
    delete job.completedTranscript;
    throw new TranscriptionCancelledError();
  }

  return cleanupCompletedTranscript(job, userId);
}

async function cleanupCompletedTranscript(job: TranscriptionJob, userId: string): Promise<SermonTranscript> {
  const transcript = job.completedTranscript;
  if (!transcript) throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
  await assertJobOwner(job);
  let cloudComplete = false;
  try {
    const closed = await deleteServerRows(job);
    if (!closed) throw new Error('Transcript job closure failed');
    try {
      queueTerminalAudioCleanup(userId, job.jobId);
    } catch (cause) {
      // Even if intent storage is full, attempt immediate removal of this closed job.
      console.warn('Temporary audio cleanup intent could not be saved', cause);
    }
    // A bounded queue drain can stop before this job; verify this job directly.
    await removeCloudAudio(userId, job.jobId);
    cloudComplete = true;
    await retryTerminalAudioCleanup(userId).catch(cause => {
      console.warn('Other queued temporary audio cleanup remains pending', cause);
    });
  } catch (cause) {
    console.warn('Temporary cloud audio could not be removed', cause);
  }
  const localComplete = await removeLocalParts(job);
  await assertJobOwner(job);
  if (!cloudComplete || !localComplete) throw new TranscriptionCleanupError(transcript);
  return transcript;
}

function failureCodeFor(cause: unknown, phase: TranscriptionFailureStage): string {
  if (cause instanceof NoSpeechError) return 'no_speech';
  if (cause instanceof TranscriptionStageError) return cause.stage;
  return phase;
}

function logFailure(job: TranscriptionJob, failureCode: string, cause: unknown) {
  const detail = cause instanceof TranscriptionStageError ? cause.detail : {};
  console.warn('Transcription failed', {
    jobId: job.jobId,
    stage: failureCode,
    partCount: job.parts.length,
    errorName: cause instanceof Error ? cause.name : typeof cause,
    ...detail,
  });
}

export async function runTranscriptionJob(
  job: TranscriptionJob,
  fileName: string,
  onProgress: (p: TranscriptionProgress) => void,
): Promise<SermonTranscript> {
  const { userId, accessToken } = await getSignedInUserId();
  if (job.ownerId && job.ownerId !== userId) throw new TranscriptionError(SIGN_IN_MESSAGE);
  job.ownerId = userId;
  assertActive(job);
  job.durability?.pending();
  // A saved result is terminal: retry may clean up, but may never dispatch again.
  if (job.completedTranscript) return cleanupCompletedTranscript(job, userId);
  let phase: TranscriptionFailureStage = 'native_prepare_failed';
  try {
    await saveServerState(job, userId, 'processing');
    if (job.parts.length === 0) await prepareParts(job, fileName, userId, onProgress);
    phase = 'upload_failed';
    await uploadPendingParts(job, userId, accessToken, onProgress);
    phase = 'edge_function_failed';
    await transcribeParts(job, userId, onProgress);
    phase = 'finalization_failed';
    onProgress({ stage: 'finalizing' });
    return await finalizeJob(job, userId);
  } catch (cause) {
    if (job.cancelled || cause instanceof TranscriptionCancelledError) throw new TranscriptionCancelledError();
    if (job.completedTranscript) throw cause;
    const failureCode = failureCodeFor(cause, phase);
    logFailure(job, failureCode, cause);
    await failJob(job, userId, failureCode).catch(() => undefined);
    if (cause instanceof TranscriptionError) throw cause;
    throw new TranscriptionError(TRANSCRIPT_FAILURE_MESSAGE);
  }
}

async function failJob(job: TranscriptionJob, userId: string, failureCode: string) {
  await saveServerState(job, userId, 'failed', failureCode);
  await assertJobOwner(job);
  try {
    await removeCloudAudio(userId, job.jobId);
  } catch (cause) {
    console.warn('Temporary cloud audio could not be removed after failure', cause);
  }
}

export async function cancelTranscriptionJob(job: TranscriptionJob): Promise<boolean> {
  job.cancelled = true;
  let cancellationSettled = false;
  try {
    const result = await sermonRecorderNative.cancelTranscriptionUploads({ jobId: job.jobId });
    cancellationSettled = result?.settled === true;
  } catch (cause) {
    console.warn('Native transcription uploads could not be cancelled', cause);
  }
  if (!cancellationSettled) return false;
  let remoteComplete = false;
  let localComplete = false;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!job.ownerId && !job.registered) {
      remoteComplete = true;
    } else if (job.ownerId && userId === job.ownerId) {
      // Close the write window before inspecting the bucket.
      if (await deleteServerRows(job)) {
        await assertJobOwner(job);
        await removeCloudAudio(job.ownerId, job.jobId);
        remoteComplete = true;
        if (job.completedTranscript) {
          await retryTerminalAudioCleanup(job.ownerId).catch(() => undefined);
        }
      }
    }
  } catch (cause) {
    console.warn('Temporary cloud audio could not be removed after cancel', cause);
  } finally {
    localComplete = await removeLocalParts(job);
  }
  return remoteComplete && localComplete;
}

export function hasTranscriptionConsent(profileId: string): boolean {
  return localStorage.getItem(consentKey(profileId)) === 'granted';
}

export function grantTranscriptionConsent(profileId: string) {
  localStorage.setItem(consentKey(profileId), 'granted');
}

function consentKey(profileId: string) {
  return `solapath.transcriptionConsent.${profileId}`;
}

export async function discardServerTranscript(recordingId: string, expectedOwnerId?: string) {
  const { userId } = await getSignedInUserId();
  if (expectedOwnerId && expectedOwnerId !== userId) throw new TranscriptionError(SIGN_IN_MESSAGE);
  const { error } = await supabase.from('sermon_transcripts').delete().eq('recording_id', recordingId).eq('user_id', userId);
  if (error) throw new TranscriptionError(TRANSCRIPT_CLEANUP_FAILURE_MESSAGE);
}
