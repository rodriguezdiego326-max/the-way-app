import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getSermonInsights, saveSermonInsights,
  type SermonInsightsRecord, type SermonRecordingMeta, type SermonTranscript,
} from '@/lib/sermonRecordingStore';
import {
  hasSermonInsightsConsent, grantSermonInsightsConsent, requestSermonInsights, transcriptFingerprint,
  sermonInsightsLengthIssue, SERMON_INSIGHTS_FAILURE_MESSAGE, SermonInsightsError,
} from '@/lib/sermonInsights';
import { useLanguage } from '@/lib/i18n';

export type InsightsStage = 'reading' | 'creating' | 'finalizing';

interface Scope {
  metaId: string | null;
  profileId: string | null;
  transcript: SermonTranscript | null;
  transcriptLoaded: boolean;
  language: string;
  active: boolean;
  job: AbortController | null;
}

interface View {
  scope: Scope;
  record: SermonInsightsRecord | null;
  loaded: boolean;
  stage: InsightsStage | null;
  error: string | null;
  consented: boolean;
}

const initialView = (scope: Scope): View => ({
  scope, record: null, loaded: false, stage: null, error: null, consented: false,
});

export function useSermonInsights(
  meta: SermonRecordingMeta | null,
  transcript: SermonTranscript | null,
  transcriptLoaded: boolean,
) {
  const { language } = useLanguage();
  const metaId = meta?.id ?? null;
  const profileId = meta?.profileId ?? null;
  const scope = useMemo<Scope>(() => ({
    metaId, profileId, transcript, transcriptLoaded, language, active: false, job: null,
  }), [metaId, profileId, transcript, transcriptLoaded, language]);
  const [storedView, setView] = useState(() => initialView(scope));
  const view = storedView.scope === scope ? storedView : initialView(scope);
  const publish = useCallback((patch: Partial<Omit<View, 'scope'>>) => {
    if (!scope.active) return;
    setView(previous => ({ ...(previous.scope === scope ? previous : initialView(scope)), ...patch }));
  }, [scope]);

  useEffect(() => {
    const { metaId, profileId, transcript, transcriptLoaded, language } = scope;
    scope.active = true;
    let cancelled = false;
    if (profileId) publish({ consented: hasSermonInsightsConsent(profileId) });
    if (transcriptLoaded && metaId && profileId && transcript?.recordingId === metaId) {
      Promise.all([getSermonInsights(metaId), transcriptFingerprint(transcript.text)])
        .then(([stored, fingerprint]) => {
          if (!cancelled && stored?.transcriptFingerprint === fingerprint && stored.language === language) {
            publish({ record: stored });
          }
        })
        .catch(() => { /* Saved Insights are left intact if reading fails. */ })
        .finally(() => { if (!cancelled) publish({ loaded: true }); });
    } else if (transcriptLoaded) {
      publish({ loaded: true });
    }
    return () => {
      cancelled = true;
      scope.active = false;
      scope.job?.abort();
    };
  }, [scope, publish]);

  const grantConsent = useCallback(() => {
    if (!scope.active || !profileId) return;
    grantSermonInsightsConsent(profileId);
    publish({ consented: true });
  }, [profileId, scope, publish]);

  const lengthIssue = transcript ? sermonInsightsLengthIssue(transcript.text) : null;

  const generate = useCallback(async (): Promise<boolean> => {
    if (!scope.active || scope.job || !view.loaded || !meta || transcript?.recordingId !== meta.id ||
        lengthIssue || !hasSermonInsightsConsent(meta.profileId)) return false;
    const job = new AbortController();
    scope.job = job;
    publish({ error: null, stage: 'reading' });
    try {
      const fingerprint = await transcriptFingerprint(transcript.text);
      if (job.signal.aborted) return false;
      publish({ stage: 'creating' });
      const insights = await requestSermonInsights({
        transcript: transcript.text,
        title: meta.title,
        preacher: meta.preacher,
        serviceName: meta.serviceName,
        responseLanguage: language === 'es' ? 'Spanish' : 'English',
      }, meta.profileId, job.signal);
      if (job.signal.aborted) return false;
      publish({ stage: 'finalizing' });
      const next: SermonInsightsRecord = {
        recordingId: meta.id,
        transcriptFingerprint: fingerprint,
        insights,
        createdAt: new Date().toISOString(),
        language,
      };
      await saveSermonInsights(next, meta.profileId, transcript, job.signal);
      if (job.signal.aborted) return false;
      publish({ record: next });
      return true;
    } catch (cause) {
      if (!job.signal.aborted) {
        publish({ error: cause instanceof SermonInsightsError ? cause.message : SERMON_INSIGHTS_FAILURE_MESSAGE });
      }
      return false;
    } finally {
      scope.job = null;
      publish({ stage: null });
    }
  }, [meta, transcript, view.loaded, language, scope, publish, lengthIssue]);

  return {
    record: view.record,
    loaded: view.loaded,
    stage: view.stage,
    error: view.error,
    isGenerating: view.stage !== null,
    consented: view.consented,
    lengthIssue,
    grantConsent,
    generate,
    clearError: () => publish({ error: null }),
  };
}

export type SermonInsightsState = ReturnType<typeof useSermonInsights>;
