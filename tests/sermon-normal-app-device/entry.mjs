import { registerPlugin } from '@capacitor/core';
import { beginSermonCapture, finishSermonCapture, getSermonTranscript, listSermonCaptureIntents,
  listSermonRecordings, saveSermonTranscript, updateSermonRecordingDetails } from '@/lib/sermonRecordingStore';
import { changeFixtureSession, isFixtureOwner, owner, peer } from './services.mjs';
import { createInsightsFetch, failureMessage, recordingTitle, summary, transcript } from './insights-fixture.mjs';

const completedId = '50000000-0000-4000-8000-000000000004';
const interruptedId = '50000000-0000-4000-8000-000000000005';
const generatedDurationMs = 390_000;
const metadataKey = 'solapath-normal-app-first-process';
const bridge = registerPlugin('SermonRecorder');
const note = stage => globalThis.__solapathRecoveryNote?.(stage);

async function initialize() {
  note('entry-start');
  if (location.protocol !== 'capacitor:' || location.hostname !== __RECOVERY_HOST__) {
    throw Error('Wrong app storage origin');
  }
  // These APIs are outside the test even if unrelated normal screens are opened.
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
    Object.defineProperty(window, name, { configurable: false, value: undefined });
  }
  if (navigator.mediaDevices) {
    for (const name of ['getUserMedia', 'getDisplayMedia']) {
      Object.defineProperty(navigator.mediaDevices, name,
        { configurable: false, value: () => Promise.reject(new DOMException('Offline recovery test', 'NotAllowedError')) });
    }
  }
  window.open = () => null;
  window.fetch = createInsightsFetch(window.fetch.bind(window), isFixtureOwner);

  const first = JSON.parse(localStorage.getItem(metadataKey) ?? 'null');
  const files = await bridge.probe({ command: first ? 'reopen' : 'seed' });
  const existing = await listSermonRecordings(owner);
  const pending = await listSermonCaptureIntents(owner);
  if (first) {
    if (![...existing, ...pending].some(row => row.id === interruptedId)) throw Error('Recovery record missing');
  } else {
    if (!existing.some(row => row.id === completedId)) {
      const intent = pending.find(row => row.id === completedId) ?? await beginSermonCapture(owner, completedId);
      await finishSermonCapture(intent, generatedDurationMs);
    }
    await updateSermonRecordingDetails(completedId, { title: recordingTitle, preacher: null, serviceName: null });
    await saveSermonTranscript({ recordingId: completedId, text: transcript, createdAt: new Date().toISOString() });
    if (![...existing, ...pending].some(row => row.id === interruptedId)) await beginSermonCapture(owner, interruptedId);
    localStorage.setItem(metadataKey, JSON.stringify({ pid: files.pid, nonce: files.nonce }));
  }
  if (!await savedRecordingIsIntact()) throw Error('Generated recording readback failed');
  note('saved-recording-verified');
  note('storage-ready');
  const relaunch = first && first.pid !== files.pid && first.nonce !== files.nonce;
  const badge = document.createElement('details');
  badge.style.cssText = 'position:fixed;z-index:1000;right:6px;bottom:78px;padding:6px 10px;background:#182525;color:white;border-radius:6px';
  const summary = document.createElement('summary');
  summary.textContent = 'Offline recovery test';
  badge.append(summary);
  const status = document.createElement('p');
  status.textContent = `Source ${__RECOVERY_SOURCE__.slice(0, 12)} · ${relaunch ? 'Transcript verified after process restart' : 'Generated test data ready'}`;
  badge.append(status);
  for (const [label, action] of [
    ['Simulate session loss', () => changeFixtureSession(null)],
    ['Use other test account', () => changeFixtureSession(peer)],
    ['Restore test owner', () => changeFixtureSession(owner)],
    ['Check local share result', async () => {
      const proof = await bridge.probe({ command: 'shareResult' });
      status.textContent = proof.verified ? 'Selected generated copy verified and removed' : 'Local share check pending';
    }],
  ]) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.display = 'block';
    button.onclick = () => Promise.resolve().then(action).catch(() => { status.textContent = 'Test step stopped'; });
    badge.append(button);
  }
  document.body.append(badge);
  note('app-import-start');
  await import('../../src/main.tsx');
  note('app-import-ready');
  if (files.simulator) {
    note('rehearsal-start');
    await runSimulatorRehearsal(Boolean(relaunch));
  }
}

async function savedRecordingIsIntact() {
  const recording = (await listSermonRecordings(owner)).find(row => row.id === completedId);
  return recording?.title === recordingTitle && (await getSermonTranscript(completedId))?.text === transcript;
}

async function waitFor(check, label) {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error(label);
}

const buttons = () => [...document.querySelectorAll('#root button')];
const pick = (label, prefix = false) => buttons().find(button => !button.disabled &&
  (prefix ? button.textContent.trim().startsWith(label) : button.textContent.trim() === label));
async function click(stage, label, prefix = false) {
  note(stage);
  (await waitFor(() => pick(label, prefix), stage)).click();
}
async function openSavedRecording() {
  note('open-recording');
  const findTitle = () => [...document.querySelectorAll('#root button p')]
    .find(title => title.textContent.trim() === recordingTitle)?.closest('button');
  let recording;
  try {
    recording = await waitFor(() => {
      const button = findTitle();
      return button && !button.disabled && button;
    }, 'open-recording');
  } catch {
    if (findTitle()?.disabled) throw Error('saved-recording-button-disabled');
    if (document.querySelector('#root [role="alert"]')) throw Error('saved-recording-screen-error');
    throw Error('saved-recording-title-missing');
  }
  note('saved-recording-button-found');
  recording.scrollIntoView({ block: 'nearest' });
  recording.click();
}

async function openAssistant() {
  await click('open-explore', 'Explore');
  await click('open-church', 'My Church', true);
  await click('open-assistant', 'Sermon Assistant', true);
}

async function runSimulatorRehearsal(relaunch) {
  try {
    await openAssistant();
    await openSavedRecording();
    await click('open-transcript', 'Transcript ready', true);
    const hasText = text => document.querySelector('#root').textContent.includes(text);
    await waitFor(() => hasText(transcript), 'normal-transcript-screen');
    if (relaunch) {
      await click('view-saved-insights', 'View Sermon Insights');
      await waitFor(() => hasText(summary), 'persisted-insights-after-relaunch');
      for (const label of ['Back', 'Back', 'Close']) {
        const button = await waitFor(() => document.querySelector(`#root button[aria-label="${label}"]`), label);
        button.click();
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      await click('adopt-recording', 'Recover recording');
      await waitFor(() => pick('Close') || document.querySelector('#root button[aria-label="Close"]'), 'Recovered detail');
      const recovered = (await listSermonRecordings(owner)).find(row => row.id === interruptedId);
      if (!recovered) throw Error('Capture adoption');
      if (Math.abs(recovered.durationMs - generatedDurationMs) >= 2_000) throw Error('Capture duration');
      note('adoption-verified');
      await bridge.probe({ command: 'simulatorReport', stage: 'passed', detail: 'saved_insights_reopen_and_capture_adoption' });
    } else {
      await click('generate-insights', 'Generate Sermon Insights');
      await click('confirm-insights', 'Continue & Generate');
      await waitFor(() => hasText(failureMessage) && hasText(transcript), 'retry-preserves-transcript');
      await click('retry-insights', 'Try Again');
      await waitFor(() => hasText(summary), 'generated-insights-visible');
      await bridge.probe({ command: 'simulatorReport', stage: 'ready', detail: 'insights_failure_retry_and_local_result' });
    }
  } catch (error) {
    await bridge.probe({ command: 'simulatorReport', stage: 'stopped', detail: error.message });
    throw error;
  }
}

initialize().catch(() => {
  note('initialization-error');
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = 'Offline recovery test stopped before opening SOLAPATH.';
  document.body.append(message);
});
