import { useCallback, useEffect, useRef, useState } from 'react';
import { isSermonRecorderAvailable, sermonRecorderNative, type SermonRecorderSnapshot } from '@/lib/sermonRecorderNative';
import { isSermonAccountErasureActive, beginSermonCapture, beginSermonDeletion, completeSermonDeletion, finishSermonCapture, forgetSermonCapture, type SermonCaptureIntent } from '@/lib/sermonRecordingStore';

export type SermonRecorderError = 'denied' | 'failed';
const IDLE: SermonRecorderSnapshot = { state: 'idle', elapsedMs: 0, interrupted: false, startedAt: '' };
const POLL_MS = 500;

function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : undefined;
}

export function useSermonRecorder() {
  const supported = isSermonRecorderAvailable();
  const [rawSnapshot, setSnapshot] = useState<SermonRecorderSnapshot>(IDLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SermonRecorderError | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [captureOwner, setCaptureOwner] = useState<string | null>(null);
  const viewerRef = useRef<string | null>(null);
  const capture = useRef<SermonCaptureIntent | null>(null);
  const locked = useRef(false);
  const refreshGeneration = useRef(0);

  const clearCapture = useCallback(() => {
    capture.current = null;
    setCaptureOwner(null);
  }, []);

  const refresh = useCallback(async () => {
    if (!supported || locked.current) return;
    const generation = ++refreshGeneration.current;
    const expected = capture.current;
    try {
      const next = await sermonRecorderNative.status();
      if (locked.current || generation !== refreshGeneration.current || expected !== capture.current) return;
      setSnapshot(next);
      if (next.state === 'idle' && !locked.current) clearCapture();
    } catch { setError('failed'); }
  }, [supported, clearCapture]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Finish under the original owner, even if the viewer has changed. If native
  // or metadata commit fails, leave the durable intent for owner-only recovery.
  const saveFinished = useCallback(async (intent: SermonCaptureIntent) => {
    const result = await sermonRecorderNative.finish({ fileName: intent.fileName });
    if (result.fileName !== intent.fileName) throw new Error('Capture identifier mismatch');
    setSnapshot(IDLE);
    clearCapture();
    const meta = await finishSermonCapture(intent, result.durationMs);
    return { recordingId: meta.id, interrupted: result.interrupted };
  }, [clearCapture]);

  const closeForeign = useCallback(async () => {
    const intent = capture.current;
    if (!supported || locked.current || !intent || intent.profileId === viewerRef.current) return;
    ++refreshGeneration.current;
    locked.current = true;
    setBusy(true);
    try { await saveFinished(intent); }
    catch { setError('failed'); }
    finally {
      locked.current = false;
      setBusy(false);
      await refresh();
    }
  }, [supported, saveFinished, refresh]);

  const setOwner = useCallback((owner: string | null) => {
    viewerRef.current = owner;
    setViewer(owner);
    void closeForeign();
  }, [closeForeign]);

  // Retry stopping a previous owner's native capture after an in-flight
  // permission or control operation settles; never hand it to another owner.
  const unlock = useCallback(() => {
    locked.current = false;
    setBusy(false);
    void closeForeign();
  }, [closeForeign]);

  const isLive = rawSnapshot.state !== 'idle';
  useEffect(() => {
    if (!isLive) return;
    const intervalId = window.setInterval(() => { void refresh(); void closeForeign(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') { void refresh(); void closeForeign(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(intervalId); document.removeEventListener('visibilitychange', onVisible); };
  }, [isLive, refresh, closeForeign]);

  const start = useCallback(async (owner: string) => {
    if (!supported || !owner || owner !== viewerRef.current || locked.current || capture.current || isLive) return false;
    ++refreshGeneration.current;
    locked.current = true;
    setBusy(true);
    setError(null);
    let intent: SermonCaptureIntent | null = null;
    try {
      intent = await beginSermonCapture(owner);
      if (isSermonAccountErasureActive(owner)) return false; // durable intent belongs to confirmed erasure
      if (viewerRef.current !== owner) { await forgetSermonCapture(intent); return false; }
      capture.current = intent;
      setCaptureOwner(owner);
      const next = await sermonRecorderNative.start({ fileName: intent.fileName });
      if (next.fileName !== intent.fileName || next.state === 'idle') throw new Error('Capture identifier mismatch');
      setSnapshot(next);
      return viewerRef.current === owner;
    } catch (err) {
      const denied = errorCode(err) === 'denied';
      if (denied && intent) {
        try { await forgetSermonCapture(intent); } catch { /* keep intent if unavailable */ }
        clearCapture();
      }
      setError(denied ? 'denied' : 'failed');
      return false;
    } finally {
      unlock();
      await refresh();
    }
  }, [supported, isLive, clearCapture, unlock, refresh]);

  const control = useCallback(async (owner: string, command: 'pause' | 'resume') => {
    const intent = capture.current;
    if (!supported || locked.current || !intent || intent.profileId !== owner || viewerRef.current !== owner) return false;
    ++refreshGeneration.current;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await sermonRecorderNative[command]({ fileName: intent.fileName });
      if (next.fileName !== intent.fileName) throw new Error('Capture identifier mismatch');
      setSnapshot(next);
      return true;
    } catch { setError('failed'); return false; }
    finally { unlock(); }
  }, [supported, unlock]);
  const pause = useCallback((owner: string) => control(owner, 'pause'), [control]);
  const resume = useCallback((owner: string) => control(owner, 'resume'), [control]);

  const finish = useCallback(async (owner: string) => {
    const intent = capture.current;
    if (!supported || locked.current || !intent || intent.profileId !== owner || viewerRef.current !== owner) return null;
    ++refreshGeneration.current;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await saveFinished(intent);
      return viewerRef.current === owner ? result : null;
    } catch { setError('failed'); return null; }
    finally { unlock(); await refresh(); }
  }, [supported, saveFinished, unlock, refresh]);

  const discard = useCallback(async (owner: string) => {
    const intent = capture.current;
    if (!supported || locked.current || !intent || intent.profileId !== owner || viewerRef.current !== owner) return false;
    ++refreshGeneration.current;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const deletion = await beginSermonDeletion(owner, intent.id, 'capture');
      if (viewerRef.current !== owner || deletion.fileName !== intent.fileName) throw new Error('Capture owner changed');
      await sermonRecorderNative.discard({ fileName: intent.fileName });
      setSnapshot(IDLE);
      clearCapture();
      await completeSermonDeletion(deletion);
      return viewerRef.current === owner;
    } catch { setError('failed'); return false; }
    finally { unlock(); await refresh(); }
  }, [supported, clearCapture, unlock, refresh]);

  const owned = viewer !== null && viewer === captureOwner && rawSnapshot.fileName === capture.current?.fileName;
  const snapshot = owned ? rawSnapshot : IDLE;
  return { supported, snapshot, busy, error, start, pause, resume, finish, discard, setOwner, foreignCapture: isLive && !owned, ownerId: viewer };
}
