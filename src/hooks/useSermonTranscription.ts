import { beginDurableJob, recoverRecording, releaseDurableJob } from '@/lib/transcriptionRecovery';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getSermonTranscript, deleteSermonTranscript, type SermonTranscript,
} from '@/lib/sermonRecordingStore';
import {
  createTranscriptionJob, runTranscriptionJob, cancelTranscriptionJob, discardServerTranscript,
  TranscriptionCancelledError, TranscriptionCleanupError, TranscriptionError, TRANSCRIPT_FAILURE_MESSAGE,
  TRANSCRIPT_CLEANUP_FAILURE_MESSAGE, TRANSCRIPT_SAVED_CLEANUP_MESSAGE,
  type TranscriptionJob, type TranscriptionProgress,
} from '@/lib/sermonTranscription';

export type TranscriptionStatus = 'idle' | 'running' | 'cancelling' | 'failed' | 'cleanup_failed';

interface Scope {
  recordingId: string;
  fileName: string | null;
  ownerId: string | null;
  active: boolean;
  ready: boolean;
  recoveryBlocked: boolean;
  job: TranscriptionJob | null;
  running: Promise<void> | null;
  cancelling: Promise<void> | null;
}
interface View {
  scope: Scope;
  transcript: SermonTranscript | null;
  loaded: boolean;
  status: TranscriptionStatus;
  progress: TranscriptionProgress | null;
  error: string | null;
}
const initialView = (scope: Scope): View => ({ scope, transcript: null, loaded: false, status: 'idle', progress: null, error: null });

// The detail screen supplies an owner only after validating the recording metadata.
export function useSermonTranscription(recordingId: string, fileName: string | null, ownerId: string | null) {
  const scope = useMemo<Scope>(() => ({ recordingId, fileName, ownerId, active: false, ready: false, recoveryBlocked: false, job: null, running: null, cancelling: null }), [recordingId, fileName, ownerId]);
  const [storedView, setView] = useState(() => initialView(scope));
  // Hide the previous scope during render, before the replacement effect runs.
  const view = storedView.scope === scope ? storedView : initialView(scope);
  const publish = useCallback((patch: Partial<Omit<View, 'scope'>>) => {
    if (!scope.active) return;
    setView(previous => ({ ...(previous.scope === scope ? previous : initialView(scope)), ...patch }));
  }, [scope]);

  const cancel = useCallback((): Promise<void> => {
    if (scope.cancelling) return scope.cancelling;
    const job = scope.job;
    if (!job) {
      if (!scope.ownerId || !scope.recoveryBlocked) return Promise.resolve();
      const pending = (async () => {
        publish({ status: 'cancelling', error: null });
        try {
          if (!await recoverRecording(scope.ownerId!, scope.recordingId)) throw new Error('Recovery pending');
          const saved = await getSermonTranscript(scope.recordingId);
          scope.recoveryBlocked = false;
          scope.ready = true;
          publish({ transcript: saved, loaded: true, status: 'idle', error: null });
        } catch (cause) {
          publish({ status: 'cleanup_failed', loaded: true, error: TRANSCRIPT_CLEANUP_FAILURE_MESSAGE });
          throw cause;
        } finally { scope.cancelling = null; }
      })();
      scope.cancelling = pending;
      return pending;
    }
    job.cancelled = true;
    publish({ status: 'cancelling', progress: null, error: null });
    const pending = (async () => {
      try {
        const running = scope.running;
        let complete = await cancelTranscriptionJob(job);
        // Do not offer another run while an old result can still arrive.
        if (running) {
          await running;
          // Preparation or registration may have finished after the first cleanup.
          complete = await cancelTranscriptionJob(job);
        }
        if (!complete) throw new TranscriptionError(job.completedTranscript ? TRANSCRIPT_SAVED_CLEANUP_MESSAGE : TRANSCRIPT_CLEANUP_FAILURE_MESSAGE);
        releaseDurableJob(job, true);
        if (scope.job === job) scope.job = null;
        publish({ status: 'idle', progress: null, error: null });
      } catch (cause) {
        publish({ status: 'cleanup_failed', progress: null, error: job.completedTranscript ? TRANSCRIPT_SAVED_CLEANUP_MESSAGE : TRANSCRIPT_CLEANUP_FAILURE_MESSAGE });
        throw cause;
      } finally {
        scope.cancelling = null;
      }
    })();
    scope.cancelling = pending;
    return pending;
  }, [scope, publish]);

  useEffect(() => {
    scope.active = true;
    let abandoned = false;
    if (ownerId) {
      void (async () => {
        let saved: SermonTranscript | null = null;
        try {
          saved = await getSermonTranscript(recordingId);
          if (abandoned) return;
          if (!await recoverRecording(ownerId, recordingId)) throw new Error('Recovery pending');
          if (abandoned) return;
          scope.ready = true;
          scope.recoveryBlocked = false;
          publish({ transcript: saved, loaded: true, status: 'idle' });
        } catch {
          if (abandoned) return;
          scope.recoveryBlocked = true;
          scope.ready = false;
          publish({ transcript: saved, loaded: true, status: 'cleanup_failed',
            error: saved ? TRANSCRIPT_SAVED_CLEANUP_MESSAGE : TRANSCRIPT_CLEANUP_FAILURE_MESSAGE });
        }
      })();
    }
    return () => {
      abandoned = true;
      scope.active = false;
      // Cancellation keeps the original recording; failed cleanup retains its parts.
      const oldJob = scope.job;
      // A failed closure remains in the journal, but becomes eligible for
      // abandoned-job recovery once all in-process work has settled.
      if (oldJob) void cancel().catch(() => undefined).finally(() => releaseDurableJob(oldJob, false));
    };
  }, [scope, recordingId, ownerId, publish, cancel]);

  const run = useCallback((job: TranscriptionJob): Promise<void> => {
    if (!scope.active || !ownerId || !fileName || scope.running || scope.cancelling || job.cancelled) return Promise.resolve();
    scope.job = job;
    publish({ status: 'running', progress: { stage: 'preparing' }, error: null });
    const pending = (async () => {
      try {
        const saved = await runTranscriptionJob(job, fileName, next => {
          if (scope.job === job && !job.cancelled) publish({ progress: next });
        });
        if (scope.job !== job || job.cancelled) return;
        releaseDurableJob(job, true);
        scope.job = null;
        publish({ transcript: saved, status: 'idle', progress: null });
      } catch (cause) {
        if (scope.job !== job || job.cancelled || cause instanceof TranscriptionCancelledError) return;
        const completed = cause instanceof TranscriptionCleanupError ? cause.transcript : job.completedTranscript;
        if (completed) {
          publish({ transcript: completed, status: 'cleanup_failed', progress: null, error: cause instanceof TranscriptionError ? cause.message : TRANSCRIPT_SAVED_CLEANUP_MESSAGE });
          return;
        }
        publish({ status: 'failed', progress: null, error: cause instanceof TranscriptionError ? cause.message : TRANSCRIPT_FAILURE_MESSAGE });
      } finally {
        scope.running = null;
      }
    })();
    scope.running = pending;
    return pending;
  }, [scope, ownerId, fileName, publish]);

  const start = useCallback(() => {
    if (!scope.active || !scope.ready || scope.recoveryBlocked || !ownerId || scope.job || scope.running || scope.cancelling) return Promise.resolve();
    const job = createTranscriptionJob(recordingId);
    // The runner must reject a different current account, never adopt it.
    job.ownerId = ownerId;
    try {
      beginDurableJob(job, ownerId);
    } catch {
      scope.recoveryBlocked = true;
      scope.ready = false;
      publish({ status: 'cleanup_failed', error: TRANSCRIPT_CLEANUP_FAILURE_MESSAGE });
      return Promise.resolve();
    }
    return run(job);
  }, [scope, ownerId, recordingId, run, publish]);

  const retry = useCallback(() => {
    if (!scope.active || !scope.job || scope.job.cancelled || scope.job.completedTranscript) return Promise.resolve();
    return run(scope.job);
  }, [scope, run]);

  const removeTranscript = useCallback(async () => {
    if (!scope.active || !scope.ready || scope.recoveryBlocked || !ownerId || scope.job || scope.running || scope.cancelling) return;
    await discardServerTranscript(recordingId, ownerId);
    if (!scope.active) return;
    await deleteSermonTranscript(recordingId);
    publish({ transcript: null });
  }, [scope, recordingId, ownerId, publish]);

  return {
    transcript: view.transcript,
    loaded: view.loaded,
    status: view.status,
    progress: view.progress,
    error: view.error,
    canRetry: view.status === 'failed' && scope.job !== null && !scope.job.cancelled && !scope.job.completedTranscript,
    start, retry, cancel, removeTranscript,
  };
}

export type SermonTranscriptionState = ReturnType<typeof useSermonTranscription>;
