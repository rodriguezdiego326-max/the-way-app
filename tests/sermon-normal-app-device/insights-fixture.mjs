export const recordingTitle = 'Generated Sermon';
export const transcript = [
  'This generated sermon test describes a community studying Scripture together.',
  'The group listens carefully to the passage, reflects on its context, and discusses how to encourage one another.',
  'The closing discussion returns to the passage and asks each listener to review it during the week.',
].join(' ');
export const summary = 'Generated Insights for the offline sermon test.';
export const failureMessage = "We couldn't create sermon insights. Your transcript and recording are safe on this device.";

export function createInsightsFetch(localFetch, isFixtureOwner) {
  let calls = 0;
  return async (input, options) => {
    const request = new Request(input, options);
    const url = new URL(request.url);
    if (url.protocol === 'capacitor:' && url.host === location.host && request.method === 'GET') return localFetch(request);
    if (request.url !== 'https://offline.invalid/functions/v1/generate-sermon-insights' || request.method !== 'POST') {
      throw Error('Offline test blocks external requests');
    }
    if (!isFixtureOwner() || request.headers.get('Authorization') !== 'Bearer synthetic') {
      return Response.json({ error: 'fixture_owner_required' }, { status: 401 });
    }
    request.signal.throwIfAborted();
    const payload = await request.json();
    if (payload?.transcript !== transcript || payload.title !== recordingTitle ||
        payload.preacher !== null || payload.serviceName !== null || payload.responseLanguage !== 'English') {
      return Response.json({ error: 'generated_transcript_required' }, { status: 400 });
    }
    if (++calls === 1) return Response.json({ error: 'simulated_unavailable' }, { status: 502 });
    return Response.json({ insights: {
      summary,
      mainPoints: [],
      scriptureReferences: [],
      applicationTakeaways: [],
      reflectionQuestions: ['What stood out in the passage?', 'How did the discussion return to the passage?', 'What could you review this week?'],
      limitations: [],
      generatedAt: '2026-12-15T00:00:00Z',
      modelVersion: 'offline-test',
    } });
  };
}
