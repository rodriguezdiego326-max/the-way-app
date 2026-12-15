import { supabase } from '@/lib/supabase';
import type { SermonInsights } from '@/lib/sermonRecordingStore';
import { getStoredAppLanguage } from '@/lib/i18n';

const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY;
const REQUEST_TIMEOUT_MS = 100_000;
const CONSENT_VERSION = '1';
const MIN_TRANSCRIPT_CHARS = 200;
const MAX_TRANSCRIPT_CHARS = 150_000;

export const SERMON_INSIGHTS_FAILURE_MESSAGE = "We couldn't create sermon insights. Your transcript and recording are safe on this device.";
const SIGN_IN_MESSAGE = 'Please sign in again to create sermon insights.';

export class SermonInsightsError extends Error {}

function consentKey(profileId: string): string {
  return `solapath.sermonInsightsConsent.v${CONSENT_VERSION}.${profileId}`;
}

export function hasSermonInsightsConsent(profileId: string): boolean {
  try {
    return window.localStorage.getItem(consentKey(profileId)) === 'granted';
  } catch {
    return false;
  }
}

export function grantSermonInsightsConsent(profileId: string): void {
  window.localStorage.setItem(consentKey(profileId), 'granted');
}

export async function transcriptFingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface SermonInsightsInput {
  transcript: string;
  title: string | null;
  preacher: string | null;
  serviceName: string | null;
  responseLanguage: 'English' | 'Spanish';
}

export function sermonInsightsLengthIssue(transcript: string): string | null {
  const length = transcript.trim().length;
  if (length < MIN_TRANSCRIPT_CHARS) return 'Sermon insights need a transcript of at least 200 characters.';
  if (length > MAX_TRANSCRIPT_CHARS) return 'Sermon insights support transcripts up to 150,000 characters.';
  return null;
}

function isInsightsShape(value: unknown): value is SermonInsights {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return typeof data.summary === 'string'
    && Array.isArray(data.mainPoints)
    && Array.isArray(data.scriptureReferences)
    && Array.isArray(data.applicationTakeaways)
    && Array.isArray(data.reflectionQuestions)
    && Array.isArray(data.limitations)
    && typeof data.generatedAt === 'string'
    && typeof data.modelVersion === 'string';
}

export async function requestSermonInsights(
  input: SermonInsightsInput,
  ownerId: string,
  signal: AbortSignal,
): Promise<SermonInsights> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token || session.user.id !== ownerId) throw new SermonInsightsError(SIGN_IN_MESSAGE);
  signal.throwIfAborted();

  const request = new AbortController();
  const abort = () => request.abort();
  const timeout = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/generate-sermon-insights`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      signal: request.signal,
    });
    if (response.status === 401) throw new SermonInsightsError(SIGN_IN_MESSAGE);
    if (!response.ok) throw new SermonInsightsError(SERMON_INSIGHTS_FAILURE_MESSAGE);

    const payload = await response.json() as { insights?: unknown } | null;
    request.signal.throwIfAborted();
    if (!isInsightsShape(payload?.insights)) throw new SermonInsightsError(SERMON_INSIGHTS_FAILURE_MESSAGE);
    const current = await supabase.auth.getSession();
    request.signal.throwIfAborted();
    if (current.data.session?.user.id !== ownerId) throw new SermonInsightsError(SIGN_IN_MESSAGE);
    return payload.insights;
  } catch (error) {
    if (error instanceof SermonInsightsError) throw error;
    throw new SermonInsightsError(SERMON_INSIGHTS_FAILURE_MESSAGE);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

export function formatSermonInsightsText(insights: SermonInsights, title: string): string {
  const es = getStoredAppLanguage() === 'es';
  const lines: string[] = [title, '', es ? 'Resumen' : 'Summary', insights.summary, ''];
  if (insights.mainPoints.length) {
    lines.push(es ? 'Puntos principales' : 'Main Points');
    insights.mainPoints.forEach((point, index) => lines.push(`${index + 1}. ${point.title}: ${point.summary}`));
    lines.push('');
  }
  if (insights.scriptureReferences.length) {
    lines.push(es ? 'Escrituras mencionadas' : 'Scriptures Mentioned');
    insights.scriptureReferences.forEach((ref) => {
      const label = ref.confidence === 'explicit'
        ? (es ? 'Mencionada en el sermón' : 'Mentioned in sermon')
        : (es ? 'Referencia probable' : 'Likely reference');
      lines.push(`- ${ref.reference} (${label}): ${ref.context}`);
    });
    lines.push('');
  }
  if (insights.applicationTakeaways.length) {
    lines.push(es ? 'Aplicación' : 'Application');
    insights.applicationTakeaways.forEach((item) => lines.push(`- ${item}`));
    lines.push('');
  }
  if (insights.reflectionQuestions.length) {
    lines.push(es ? 'Reflexiona' : 'Reflect');
    insights.reflectionQuestions.forEach((question) => lines.push(`- ${question}`));
    lines.push('');
  }
  if (insights.limitations.length) {
    lines.push(es ? 'Limitaciones' : 'Limitations');
    insights.limitations.forEach((item) => lines.push(`- ${item}`));
  }
  return lines.join('\n').trim();
}
